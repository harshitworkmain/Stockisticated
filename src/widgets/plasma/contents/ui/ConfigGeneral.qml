import QtQuick
import QtQuick.Controls as Controls
import QtQuick.Layouts
import org.kde.kcmutils as KCM
import org.kde.kirigami as Kirigami
import "core.mjs" as Core
import "net.mjs" as Net

KCM.SimpleKCM {
    id: page

    property string cfg_watchlist
    property alias cfg_server: server.text
    property alias cfg_upstox: upstox.text
    property alias cfg_alpacaId: alpacaId.text
    property alias cfg_alpacaSecret: alpacaSecret.text
    property alias cfg_coingecko: coingecko.text
    property alias cfg_turnSeconds: turnSeconds.value
    property alias cfg_sync: sync.text
    property var list: cfg_watchlist ? JSON.parse(cfg_watchlist) : []
    property var found: []
    property string problem: ""

    function save(next) { cfg_watchlist = JSON.stringify(next); }

    function find(text) {
        problem = "";
        if (!text) { found = []; return; }
        const markets = Core.findMarkets(text).slice(0, 4);
        const known = markets.map((i) => i.ids.coinpaprika);
        const show = (listed, coins) => {
            if (text !== query.text.trim()) return;
            const others = coins.filter((i) => known.indexOf(i.ids.coinpaprika) < 0).slice(0, 3);
            found = markets.concat(listed.slice(0, 8), others);
        };
        Core.searchCoins(text, Net.get).then((coins) => {
            Net.get(server.text + "/v1/instruments?q=" + encodeURIComponent(text)).then(
                (reply) => show(reply.body || [], coins),
                () => { show([], coins); problem = "Can't reach the Stockisticated server"; });
        });
    }

    ColumnLayout {
        spacing: Kirigami.Units.largeSpacing

        Kirigami.Heading { level: 3; text: "Watchlist" }
        Repeater {
            model: page.list
            RowLayout {
                id: item
                required property var modelData
                required property int index
                Controls.Label {
                    Layout.fillWidth: true
                    text: item.modelData.symbol + "  " + Core.detailName(item.modelData)
                    textFormat: Text.PlainText
                    elide: Text.ElideRight
                }
                Controls.ToolButton {
                    icon.name: "go-up"
                    enabled: item.index > 0
                    Accessible.name: "Move up"
                    onClicked: {
                        const next = page.list.slice();
                        next.splice(item.index - 1, 0, next.splice(item.index, 1)[0]);
                        page.save(next);
                    }
                }
                Controls.ToolButton {
                    icon.name: "list-remove"
                    Accessible.name: "Remove"
                    onClicked: page.save(page.list.filter((_, i) => i !== item.index))
                }
            }
        }
        Kirigami.SearchField {
            id: query
            Layout.fillWidth: true
            placeholderText: "Add a company, fund, coin or index"
            onTextChanged: delay.restart()
            Timer { id: delay; interval: 250; onTriggered: page.find(query.text.trim()) }
        }
        Controls.Label { visible: page.problem !== ""; text: page.problem; color: Kirigami.Theme.negativeTextColor }
        Repeater {
            model: page.found
            Controls.Button {
                required property var modelData
                Layout.fillWidth: true
                icon.name: "list-add"
                text: modelData.symbol + "  " + Core.detailName(modelData) + "  " + Core.segmentText[modelData.segment]
                onClicked: {
                    if (!page.list.some((i) => Core.instrumentKey(i) === Core.instrumentKey(modelData)))
                        page.save(page.list.concat([modelData]));
                    query.text = "";
                }
            }
        }

        Kirigami.FormLayout {
            Controls.SpinBox { id: turnSeconds; from: 0; to: 60; Kirigami.FormData.label: "Seconds for each price in the panel (0 to stay on the first):" }
        }

        Kirigami.Heading { level: 3; text: "Price sources" }
        Controls.Label {
            Layout.fillWidth: true
            wrapMode: Text.Wrap
            text: "Everything works without a key. Upstox makes long lists of Indian prices faster, and Alpaca adds US shares. KDE saves keys here as plain text in your home folder, so use Upstox's read-only Analytics Token and Alpaca's paper trading keys, never a trading login."
        }
        Kirigami.FormLayout {
            Kirigami.PasswordField { id: upstox; Kirigami.FormData.label: "Upstox Analytics Token:" }
            Controls.TextField { id: alpacaId; Kirigami.FormData.label: "Alpaca Key ID:" }
            Kirigami.PasswordField { id: alpacaSecret; Kirigami.FormData.label: "Alpaca Secret key:" }
            Kirigami.PasswordField { id: coingecko; Kirigami.FormData.label: "CoinGecko Demo key:" }
            Kirigami.PasswordField { id: sync; Kirigami.FormData.label: "Sync code:" }
            Controls.TextField { id: server; Kirigami.FormData.label: "Server address:" }
        }
    }
}
