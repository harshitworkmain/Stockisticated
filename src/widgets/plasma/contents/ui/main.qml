import QtQuick
import QtQuick.Layouts
import org.kde.kirigami as Kirigami
import org.kde.plasma.components as PlasmaComponents
import org.kde.plasma.plasmoid
import "core.mjs" as Core
import "net.mjs" as Net

PlasmoidItem {
    id: root

    readonly property var config: Plasmoid.configuration
    readonly property var keys: ({
        upstox: config.upstox, coingecko: config.coingecko,
        alpaca: config.alpacaId && config.alpacaSecret ? config.alpacaId + ":" + config.alpacaSecret : "",
    })
    property var instruments: parse(config.watchlist)
    property var readings: ({})
    property var due: ({})
    property real syncDue: 0
    property real sendDue: 0
    property bool busy: false
    property int turn: 0
    property real stuck: 0
    property real now: Date.now()

    onKeysChanged: { readings = {}; due = {}; }

    toolTipMainText: "Stockisticated"
    switchWidth: Kirigami.Units.gridUnit * 10
    switchHeight: Kirigami.Units.gridUnit * 8

    function parse(text) {
        try { return JSON.parse(text); } catch (e) { return []; }
    }

    function describe(instrument) {
        const reading = readings[Core.instrumentKey(instrument)];
        const quote = reading ? reading.quote : null;
        if (!quote)
            return { price: "–", change: null, stale: false, note: reading && reading.error ? Core.errorText[reading.error] : "Loading" };
        const state = Core.freshness(quote, instrument.segment, Core.sources[quote.source].pollEvery, now);
        return {
            price: Core.formatPrice(quote.price, quote.currency, instrument.segment),
            change: Core.changeOf(quote, instrument.segment),
            stale: state === "stale",
            note: Core.freshnessText[state] + ", " + Core.whenText(quote, now),
        };
    }

    function tone(change) {
        if (change === null || Math.abs(change) < 0.005) return Kirigami.Theme.textColor;
        return change < 0 ? Kirigami.Theme.negativeTextColor : Kirigami.Theme.positiveTextColor;
    }

    function credits() {
        const found = {};
        instruments.forEach((i) => {
            const reading = readings[Core.instrumentKey(i)];
            const credit = reading && reading.quote ? Core.sources[reading.quote.source].credit : null;
            if (credit) found[credit.url] = credit.text;
        });
        return Object.keys(found).map((url) => '<a href="' + url + '">' + found[url] + "</a>").join(", ");
    }

    function sync() {
        const list = config.watchlist;
        const state = JSON.parse(config.synced);
        const changed = state && state.code === config.sync && state.list !== list;
        if (!config.sync || Date.now() < (changed ? sendDue : syncDue)) return;
        syncDue = Date.now() + 60000;
        // Leaves time for an answer before the same change is sent again.
        sendDue = Date.now() + 20000;
        Core.syncList(config.server, config.sync, list, state, Net.send).then((next) => {
            sendDue = 0;
            // A change made while waiting goes out with the next round.
            if (!next || config.watchlist !== list) return;
            config.synced = JSON.stringify(next.state);
            if (next.list !== list) config.watchlist = next.list;
        }, () => {});
    }

    function tick() {
        now = Date.now();
        sync();
        // A request that never ends must not stop the others for good.
        if (busy && now < stuck) return;
        const wanted = instruments.filter((i) =>
            !(Core.instrumentKey(i) in readings) || (due[Core.pickSource(i, keys)] || 0) <= now);
        if (!wanted.length) return;
        const asked = now;
        busy = true;
        stuck = asked + 30000;
        const onPart = (part) => {
            const next = Object.assign({}, readings);
            wanted.forEach((i) => {
                const key = Core.instrumentKey(i);
                if (!(key in part)) return;
                const source = Core.pickSource(i, keys);
                const old = next[key];
                next[key] = { quote: part[key].quote || (old ? old.quote : null), error: part[key].error };
                if ((due[source] || 0) <= asked) due[source] = Core.nextRead(source, part[key].error, asked);
            });
            readings = next;
            now = Date.now();
        };
        const done = () => { busy = false; };
        Core.readQuotes(wanted, keys, Net.get, { onPart: onPart }).then(done, done);
    }

    Timer {
        interval: 5000
        running: true
        repeat: true
        triggeredOnStart: true
        onTriggered: root.tick()
    }

    Timer {
        interval: Math.max(1, root.config.turnSeconds) * 1000
        running: root.config.turnSeconds > 0
        repeat: true
        onTriggered: root.turn += 1
        onRunningChanged: if (!running) root.turn = 0
    }

    compactRepresentation: MouseArea {
        readonly property var first: root.instruments.length ? root.instruments[root.turn % root.instruments.length] : undefined
        readonly property var state: first ? root.describe(first) : null
        Layout.minimumWidth: label.implicitWidth + Kirigami.Units.largeSpacing
        onClicked: root.expanded = !root.expanded

        PlasmaComponents.Label {
            id: label
            anchors.centerIn: parent
            text: !parent.first ? "Stockisticated"
                : parent.first.symbol + (parent.state.change === null ? "" : " " + Core.formatMove(parent.state.change, parent.first.segment))
            color: parent.state && parent.state.stale ? Kirigami.Theme.neutralTextColor
                : root.tone(parent.state ? parent.state.change : null)
        }
    }

    fullRepresentation: ColumnLayout {
        Layout.preferredWidth: Kirigami.Units.gridUnit * 17
        Layout.preferredHeight: Kirigami.Units.gridUnit * 20
        spacing: 0

        PlasmaComponents.ScrollView {
            Layout.fillWidth: true
            Layout.fillHeight: true

            ListView {
                model: root.instruments
                delegate: GridLayout {
                    id: row
                    required property var modelData
                    readonly property var state: root.describe(modelData)
                    width: ListView.view.width
                    columns: 2
                    rowSpacing: 0

                    PlasmaComponents.Label {
                        Layout.fillWidth: true
                        Layout.topMargin: Kirigami.Units.smallSpacing
                        text: row.modelData.symbol
                        font.bold: true
                        elide: Text.ElideRight
                    }
                    PlasmaComponents.Label {
                        Layout.alignment: Qt.AlignRight
                        text: row.state.price
                    }
                    PlasmaComponents.Label {
                        Layout.fillWidth: true
                        Layout.bottomMargin: Kirigami.Units.smallSpacing
                        text: row.state.note
                        font: Kirigami.Theme.smallFont
                        color: row.state.stale ? Kirigami.Theme.neutralTextColor : Kirigami.Theme.disabledTextColor
                        elide: Text.ElideRight
                    }
                    PlasmaComponents.Label {
                        Layout.alignment: Qt.AlignRight
                        text: row.state.change === null ? "" : Core.formatMove(row.state.change, row.modelData.segment)
                        color: root.tone(row.state.change)
                    }
                }
            }
        }
        PlasmaComponents.Label {
            Layout.fillWidth: true
            wrapMode: Text.Wrap
            text: root.credits()
            visible: text !== ""
            textFormat: Text.StyledText
            font: Kirigami.Theme.smallFont
            onLinkActivated: (link) => Qt.openUrlExternally(link)
        }
    }
}
