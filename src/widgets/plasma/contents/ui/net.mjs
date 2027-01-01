export const get = (url, headers, text) => send("GET", url, headers, null, text);

export function send(method, url, headers, content, text) {
    return new Promise((resolve, reject) => {
        const request = new XMLHttpRequest();
        request.open(method, url);
        Object.entries(headers || {}).forEach((pair) => request.setRequestHeader(pair[0], pair[1]));
        request.onreadystatechange = () => {
            if (request.readyState !== XMLHttpRequest.DONE) return;
            if (!request.status) return reject(new Error("unreachable"));
            try {
                resolve({ status: request.status, body: request.status !== 200 && request.status !== 409 ? null : text ? request.responseText : JSON.parse(request.responseText) });
            } catch (error) {
                reject(error);
            }
        };
        request.send(content || undefined);
    });
}
