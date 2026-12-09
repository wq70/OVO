(function () {
    'use strict';

    const prefix = 'ovo-pair-1.';
    const chunkSize = 12000;
    const maxPayload = 18 * 1024 * 1024;

    function encode(value) {
        const bytes = new TextEncoder().encode(JSON.stringify(value));
        return prefix + btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(''));
    }

    function decode(code, kind) {
        const input = code.trim();
        try {
            if (!input.startsWith(prefix) || input.length > 65000) throw new Error();
            const bytes = Uint8Array.from(atob(input.slice(prefix.length)), value => value.charCodeAt(0));
            const packet = JSON.parse(new TextDecoder().decode(bytes));
            if (packet.description?.type !== kind || typeof packet.description.sdp !== 'string') throw new Error();
            if (kind === 'offer' && !/^https?:\/\//.test(packet.origin || '')) throw new Error();
            return packet;
        } catch {
            throw new Error(`请粘贴完整的${kind === 'offer' ? '酒馆配对码' : 'OVO 回执码'}。`);
        }
    }

    function gathered(peer) {
        if (peer.iceGatheringState === 'complete') return Promise.resolve();
        return new Promise((resolve, reject) => {
            const cleanup = () => {
                clearTimeout(timer);
                peer.removeEventListener('icegatheringstatechange', check);
            };
            const check = () => {
                if (peer.iceGatheringState === 'complete') { cleanup(); resolve(); }
            };
            const timer = setTimeout(() => { cleanup(); reject(new Error('浏览器没准备好直连，请重新生成配对码。')); }, 10000);
            peer.addEventListener('icegatheringstatechange', check);
            check();
        });
    }

    function transport(peer, channel) {
        let received = '';
        let work = Promise.resolve();
        const adapter = {
            onmessage: null,
            onmessageerror: null,
            onclose: null,
            start() {},
            close() { channel.close(); peer.close(); },
            postMessage(message) {
                const json = JSON.stringify(message);
                if (json.length > maxPayload) throw new Error('这次共享的内容太大，请减少选择或在 OVO 查看附件。');
                if (channel.readyState !== 'open') throw new Error('浏览器直连已断开。');
                work = work.catch(() => {}).then(async () => {
                    for (let start = 0; start < json.length;) {
                        while (channel.bufferedAmount > 512 * 1024 && channel.readyState === 'open') {
                            await new Promise(resolve => setTimeout(resolve, 25));
                        }
                        if (channel.readyState !== 'open') throw new Error('浏览器直连已断开。');
                        let end = Math.min(start + chunkSize, json.length);
                        const tail = json.charCodeAt(end - 1);
                        if (end < json.length && tail >= 0xd800 && tail <= 0xdbff) end--;
                        channel.send((end === json.length ? '1' : '0') + json.slice(start, end));
                        start = end;
                    }
                }).catch(error => adapter.onmessageerror?.(error));
            },
        };
        channel.addEventListener('message', ({ data }) => {
            if (typeof data !== 'string' || data.length > chunkSize + 1 || !/^[01]/.test(data)) return;
            received += data.slice(1);
            if (received.length > maxPayload) { received = ''; adapter.close(); return; }
            if (data[0] === '1') {
                const complete = received;
                received = '';
                try { adapter.onmessage?.({ data: JSON.parse(complete) }); }
                catch (error) { adapter.onmessageerror?.(error); }
            }
        });
        channel.addEventListener('close', () => { peer.close(); adapter.onclose?.(); });
        channel.addEventListener('error', error => adapter.onmessageerror?.(error));
        return adapter;
    }

    function peerConnection() {
        if (!globalThis.RTCPeerConnection) throw new Error('这个浏览器不支持配对码直连，请用普通浏览器打开。');
        return new RTCPeerConnection({ iceServers: [] });
    }

    async function invite(origin, onConnect) {
        const peer = peerConnection();
        try {
            const channel = peer.createDataChannel('ovo-tavern');
            const adapter = transport(peer, channel);
            channel.addEventListener('open', () => onConnect(adapter), { once: true });
            await peer.setLocalDescription(await peer.createOffer());
            await gathered(peer);
            return {
                code: encode({ origin, description: peer.localDescription.toJSON() }),
                accept: async code => {
                    try { await peer.setRemoteDescription(decode(code, 'answer').description); }
                    catch (error) { throw new Error(error.name === 'Error' ? error.message : '此回执与当前配对码不匹配。'); }
                },
                close: () => peer.close(),
            };
        } catch (error) { peer.close(); throw error; }
    }

    async function answer(code, onConnect) {
        const { origin, description } = decode(code, 'offer');
        const peer = peerConnection();
        try {
            peer.addEventListener('datachannel', event => {
                const adapter = transport(peer, event.channel);
                if (event.channel.readyState === 'open') onConnect(adapter, origin);
                else event.channel.addEventListener('open', () => onConnect(adapter, origin), { once: true });
            }, { once: true });
            await peer.setRemoteDescription(description);
            await peer.setLocalDescription(await peer.createAnswer());
            await gathered(peer);
            return { code: encode({ description: peer.localDescription.toJSON() }), close: () => peer.close() };
        } catch (error) { peer.close(); throw error; }
    }

    globalThis.OvoTavernTransport = { invite, answer };
})();
