/**
 * Simple WebRTC PeerManager for P2P multiplayer.
 * Uses Socket.io only as the signalling channel to exchange offers, answers, and ICE candidates.
 * Game state (movement, shots, hits, spawns) travels directly between peers via RTCDataChannel.
 */

class PeerManager {
    constructor(localId, signallingSocket) {
        this.localId = String(localId);
        this.socket = signallingSocket;
        this.peers = new Map(); // remoteId -> { pc, dataChannel, pendingIce }
        this.onMessage = null;  // (msg, fromId) => void
        this.onPeerOpen = null; // (fromId) => void
        this.onPeerClose = null;// (fromId) => void
        this._setupSignalling();
    }

    _setupSignalling() {
        if (!this.socket) return;
        this.socket.on('signal', (payload) => {
            if (!payload || !payload.from) return;
            const from = String(payload.from);
            if (from === this.localId) return;

            const { type, data } = payload;
            let peer = this.peers.get(from);

            if (type === 'offer') {
                if (!peer) {
                    peer = this._createPeer(from, false);
                }
                peer.pc.setRemoteDescription(new RTCSessionDescription(data))
                    .then(() => {
                        this._flushPendingIce(peer);
                        return peer.pc.createAnswer();
                    })
                    .then((answer) => peer.pc.setLocalDescription(answer))
                    .then(() => {
                        this.socket.emit('signal', { to: from, type: 'answer', data: peer.pc.localDescription });
                    })
                    .catch((err) => console.warn('[P2P] Offer handling error:', err));
            } else if (type === 'answer') {
                if (peer && peer.pc) {
                    peer.pc.setRemoteDescription(new RTCSessionDescription(data))
                        .then(() => this._flushPendingIce(peer))
                        .catch((err) => console.warn('[P2P] Answer handling error:', err));
                }
            } else if (type === 'ice') {
                if (!data) return;
                if (peer && peer.pc && peer.pc.remoteDescription) {
                    peer.pc.addIceCandidate(new RTCIceCandidate(data)).catch((err) => {
                        console.warn('[P2P] ICE error:', err);
                    });
                } else if (peer) {
                    peer.pendingIce.push(data);
                }
            }
        });
    }

    _flushPendingIce(peer) {
        if (!peer || !peer.pendingIce || !peer.pendingIce.length) return;
        peer.pendingIce.forEach((cand) => {
            peer.pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
        });
        peer.pendingIce = [];
    }

    _createPeer(remoteId, isInitiator) {
        const id = String(remoteId);
        if (this.peers.has(id)) return this.peers.get(id);

        const pc = new RTCPeerConnection({
            iceServers: [
                { urls: 'stun:stun.l.google.com:19302' },
                { urls: 'stun:stun1.l.google.com:19302' }
            ]
        });

        const peer = { pc, dataChannel: null, pendingIce: [] };
        this.peers.set(id, peer);

        if (isInitiator) {
            try {
                const dc = pc.createDataChannel('game');
                peer.dataChannel = dc;
                this._setupDataChannel(dc, id);
            } catch (e) {
                console.error('[P2P] Failed to create data channel:', e);
            }
        }

        pc.ondatachannel = (event) => {
            peer.dataChannel = event.channel;
            this._setupDataChannel(event.channel, id);
        };

        pc.onicecandidate = (event) => {
            if (event.candidate && this.socket) {
                this.socket.emit('signal', { to: id, type: 'ice', data: event.candidate });
            }
        };

        pc.onconnectionstatechange = () => {
            if (['disconnected', 'failed', 'closed'].includes(pc.connectionState)) {
                this.removePeer(id);
            }
        };

        if (isInitiator) {
            pc.createOffer()
                .then((offer) => pc.setLocalDescription(offer))
                .then(() => {
                    if (this.socket) {
                        this.socket.emit('signal', { to: id, type: 'offer', data: pc.localDescription });
                    }
                })
                .catch((err) => console.warn('[P2P] Offer error:', err));
        }

        return peer;
    }

    connectTo(remoteId) {
        const id = String(remoteId);
        if (this.peers.has(id)) return;
        // Deterministic tie-breaker: peer with higher ID initiates offer
        const isInitiator = this.localId > id;
        this._createPeer(id, isInitiator);
    }

    _setupDataChannel(dc, remoteId) {
        dc.binaryType = 'arraybuffer';
        dc.onopen = () => {
            console.log(`[P2P] DataChannel connected with ${remoteId}`);
            if (this.onPeerOpen) this.onPeerOpen(remoteId);
        };
        dc.onclose = () => {
            console.log(`[P2P] DataChannel closed with ${remoteId}`);
            if (this.onPeerClose) this.onPeerClose(remoteId);
        };
        dc.onerror = (err) => {
            console.warn(`[P2P] DataChannel error with ${remoteId}:`, err);
        };
        dc.onmessage = (event) => {
            try {
                const msg = JSON.parse(event.data);
                if (this.onMessage) this.onMessage(msg, remoteId);
            } catch (e) {
                console.error('[P2P] Failed to parse message:', e);
            }
        };
    }

    hasPeer(remoteId) {
        const p = this.peers.get(String(remoteId));
        return !!(p && p.dataChannel && p.dataChannel.readyState === 'open');
    }

    hasOpenPeers() {
        for (const peer of this.peers.values()) {
            if (peer.dataChannel && peer.dataChannel.readyState === 'open') {
                return true;
            }
        }
        return false;
    }

    openCount() {
        let count = 0;
        for (const peer of this.peers.values()) {
            if (peer.dataChannel && peer.dataChannel.readyState === 'open') {
                count++;
            }
        }
        return count;
    }

    send(msg) {
        const data = JSON.stringify(msg);
        let sentCount = 0;
        this.peers.forEach(({ dataChannel }) => {
            if (dataChannel && dataChannel.readyState === 'open') {
                try {
                    dataChannel.send(data);
                    sentCount++;
                } catch (e) {
                    console.warn('[P2P] Broadcast error:', e);
                }
            }
        });
        return sentCount > 0;
    }

    sendTo(remoteId, msg) {
        const peer = this.peers.get(String(remoteId));
        if (peer && peer.dataChannel && peer.dataChannel.readyState === 'open') {
            try {
                peer.dataChannel.send(JSON.stringify(msg));
                return true;
            } catch (e) {
                console.warn(`[P2P] SendTo ${remoteId} error:`, e);
            }
        }
        return false;
    }

    removePeer(remoteId) {
        const id = String(remoteId);
        const peer = this.peers.get(id);
        if (peer) {
            try { if (peer.dataChannel) peer.dataChannel.close(); } catch (e) {}
            try { if (peer.pc) peer.pc.close(); } catch (e) {}
            this.peers.delete(id);
            if (this.onPeerClose) this.onPeerClose(id);
        }
    }

    closeAll() {
        this.peers.forEach((peer) => {
            try { if (peer.dataChannel) peer.dataChannel.close(); } catch (e) {}
            try { if (peer.pc) peer.pc.close(); } catch (e) {}
        });
        this.peers.clear();
    }
}

if (typeof window !== 'undefined') {
    window.PeerManager = PeerManager;
}
if (typeof module !== 'undefined' && module.exports) {
    module.exports = PeerManager;
}
