(function () {
    'use strict';
    // 音乐入口和播放器共用此开关。
    const playbackEnabled = true;
    const pausedMessage = '音乐功能暂时关闭，完善后会重新开放。';
    const platforms = ['netease', 'tencent', 'kuwo', 'kugou', 'qishui', 'joox', 'bilibili', 'local', 'spotify'];
    const spotifyId = value => typeof value === 'string' && /^[a-z0-9]{22}$/i.test(value) ? value : '';
    const spotifyUrl = (kind, id) => `https://open.spotify.com/${kind}/${id}`;
    const text = (v, n = 500) => typeof v === 'string' || typeof v === 'number' ? String(v).slice(0, n) : '';
    function mediaUrl(value, kind = 'image') {
        const s = text(value, typeof value === 'string' && value.startsWith('data:image/') ? 2100000 : 12000).trim();
        if (/^https?:\/\//i.test(s)) {
            try { const u = new URL(s); return u.username || u.password ? '' : u.href; } catch (_) { return ''; }
        }
        if (kind === 'image' && /^data:image\/(png|jpeg|webp|gif);base64,[a-z0-9+/=]+$/i.test(s)) return s;
        return '';
    }
    function artistCredits(value) {
        if (!Array.isArray(value)) return [];
        return value.slice(0, 50).flatMap(entry => {
            const name = text(entry?.name ?? entry, 200).trim();
            const id = text(entry?.id, 200).trim();
            return name ? [{ name, ...(/^[\w-]+$/.test(id) ? { id } : {}) }] : [];
        });
    }
    const artistNameKey = name => text(name).normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
    function track(value) {
        if (!value || typeof value !== 'object' || !platforms.includes(value.platform)) return null;
        const id = text(value.id, 200).trim();
        if (!id || /[\x00-\x1f]/.test(id) || (value.platform === 'spotify' && !spotifyId(id))) return null;
        const artists = artistCredits(value.artists);
        return {
            key: `${value.platform}:${id}`, id, platform: value.platform,
            name: text(value.name, 250) || '未命名歌曲', artist: text(value.artist, 400) || '未知歌手',
            album: text(value.album, 250), cover: mediaUrl(value.cover),
            duration: Math.max(0, Math.min(86400, Number(value.duration) || 0)),
            provider: text(value.provider, 100), picId: text(value.picId, 200), lyricId: text(value.lyricId, 200),
            ...(artists.length ? { artists } : {}),
            ...(value.platform === 'local' ? { assetId: text(value.assetId, 200) || id } : {}),
            ...(typeof value.lyric === 'string' ? { lyric: value.lyric.slice(0, 150000) } : {})
        };
    }
    function mergeTrack(previous, next) {
        if (!previous) return next;
        const knownIds = new Map(previous.artists?.filter(artist => artist.id).map(artist => [artistNameKey(artist.name), artist.id]));
        const merged = { ...previous, ...next };
        if (next.artists && knownIds.size) {
            merged.artists = next.artists.map(artist => {
                const id = artist.id || knownIds.get(artistNameKey(artist.name));
                return id ? { ...artist, id } : artist;
            });
        }
        return merged;
    }
    function library(raw) {
        raw = raw && typeof raw === 'object' ? raw : {};
        const byKey = new Map();
        (Array.isArray(raw.tracks) ? raw.tracks : []).slice(0, 30000).forEach(v => { const t = track(v); if (t) byKey.set(t.key, t); });
        const keys = list => [...new Set((Array.isArray(list) ? list : []).filter(k => byKey.has(k)))];
        const ids = new Set();
        const playlists = (Array.isArray(raw.playlists) ? raw.playlists : []).slice(0, 1000).map(p => {
            if (!p || !text(p.id, 100) || ids.has(String(p.id))) return null;
            ids.add(String(p.id));
            const sourceId = spotifyId(p.spotifyId);
            const entries = sourceId && Array.isArray(p.keys) ? p.keys.filter(k => byKey.has(k)).slice(0, 3000) : keys(p.keys);
            return { id: text(p.id, 100), name: text(p.name, 100) || '我的歌单', description: text(p.description, 1000), cover: mediaUrl(p.cover), keys: entries, updatedAt: Number(p.updatedAt) || Date.now(), ...(sourceId ? { spotifyId: sourceId } : {}),
                ...(typeof p.sharedWith==='string' && p.sharedWith ? {sharedWith:text(p.sharedWith,160),
                    contributions:(Array.isArray(p.contributions)?p.contributions:[]).slice(0,3000)
                        .filter(n=>n && entries.includes(n.key)).map(n=>({key:n.key, role:n.role==='char'?'char':'user',
                            name:text(n.name,80),reason:text(n.reason,120),at:Number(n.at)||0}))} : {}) };
        }).filter(Boolean);
        return { version: 1, tracks: [...byKey.values()], playlists, liked: keys(raw.liked), recent: keys(raw.recent).slice(0, 200), queue: (Array.isArray(raw.queue) ? raw.queue : []).filter(k => byKey.has(k)).slice(0, 5000), current: byKey.has(raw.current) ? raw.current : '', position: Number.isFinite(Number(raw.position)) ? Math.max(0, Math.min(86400, Number(raw.position))) : 0, mode: ['order', 'loop', 'one', 'shuffle'].includes(raw.mode) ? raw.mode : 'order', volume: Number.isFinite(raw.volume) ? Math.max(0, Math.min(1, raw.volume)) : 0.8 };
    }
    const lyricTime = ([, minutes, seconds, fraction]) => Number(seconds) < 60
        ? Number(minutes) * 60 + Number(seconds) + Number(`0.${fraction || 0}`) : NaN;
    function enhancedLyric(content, lineTime) {
        const tags = [...content.matchAll(/<(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?>/g)];
        if (!tags.length) return { text: content };
        const plain = content.replace(/<(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?>/g, '');
        const words = [];
        let time = lineTime, start = 0;
        for (const tag of tags) {
            const end = lyricTime(tag);
            if (!Number.isFinite(end) || end < time) return { text: plain };
            const part = content.slice(start, tag.index);
            if (part) words.push({ text: part, time, end });
            time = end;
            start = tag.index + tag[0].length;
        }
        if (start < content.length) words.push({ text: content.slice(start), time });
        return words.length ? { text: plain, words } : { text: plain };
    }
    function lrc(source) {
        const lines = []; let offset = 0;
        for (const row of text(source, 150000).split(/\r?\n/)) {
            const off = row.match(/\[offset:([+-]?\d+)\]/i); if (off) offset = Number(off[1]) / 1000;
            const times = [...row.matchAll(/\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g)].map(lyricTime).filter(Number.isFinite);
            if (!times.length) continue;
            const content = row.replace(/\[[^\]]*\]/g, '').trim();
            const line = enhancedLyric(content, times[0]);
            for (const time of times) lines.push({ ...line, time, shift: time - times[0] });
        }
        return lines.map(({ text, time, words, shift }) => ({
            text, time: Math.max(0, time + offset),
            ...(words && { words: words.map(word => ({
                text: word.text, time: Math.max(0, word.time + shift + offset),
                ...(word.end !== undefined && { end: Math.max(0, word.end + shift + offset) })
            })) })
        })).sort((a, b) => a.time - b.time);
    }
    function yrc(source) {
        const lines = [];
        for (const row of text(source, 150000).split(/\r?\n/)) {
            const header = row.match(/^\s*\[(\d{1,10}),(\d{1,10})\]/);
            if (!header) continue;
            const words = [...row.slice(header[0].length).matchAll(/\((\d{1,10}),(\d{1,10}),\d+\)(.*?)(?=\(\d{1,10},\d{1,10},\d+\)|$)/g)]
                .filter(([, , , part]) => part.length)
                .map(([, start, duration, part]) => ({ text: part, time: Number(start) / 1000, end: (Number(start) + Number(duration)) / 1000 }));
            const line = words.map(word => word.text).join('');
            if (!line.trim() || words.some((word, index) => index > 0 && word.time < words[index - 1].time)) continue;
            lines.push({ text: line, time: Number(header[1]) / 1000, words });
        }
        return lines.sort((a, b) => a.time - b.time);
    }
    function parseLink(input, platform = 'netease', kind = 'playlist') {
        let s = text(input, 3000).trim();
        if (/^[\w-]{1,200}$/.test(s)) return { platform, id: s, kind };
        try {
            const u = new URL(s.match(/https?:\/\/[^\s]+/)?.[0] || s);
            const host = u.hostname.toLowerCase();
            if (host === 'music.163.com' || host.endsWith('.music.163.com')) platform = 'netease';
            else if (host === 'y.qq.com' || host.endsWith('.y.qq.com')) platform = 'tencent';
            else throw new Error();
            const q = new URLSearchParams((u.hash.includes('?') ? u.hash.split('?')[1] : u.search).replace(/^\?/, ''));
            const id = q.get('id') || q.get('disstid') || q.get('songmid') || u.pathname.match(/\/(?:playlist|songDetail|song|album)\/([\w-]+)/)?.[1];
            if (!id || !/^[\w-]{1,200}$/.test(id)) throw new Error();
            return { platform, id, kind: /(?:song|songDetail)/i.test(u.pathname + u.hash) ? 'song' : kind };
        } catch (_) { throw new Error('请填写歌曲／歌单 ID，或网易云、QQ 音乐的完整链接'); }
    }
    function parseSpotifyPlaylist(input) {
        const raw = text(input, 3000).trim();
        const uri = raw.match(/^spotify:playlist:([a-z0-9]{22})$/i);
        if (uri) return spotifyUrl('playlist', uri[1]);
        try {
            const url = new URL(raw.match(/https:\/\/[^\s]+/i)?.[0] || raw);
            if (url.protocol === 'https:' && !url.username && !url.password && !url.port) {
                const match = url.pathname.match(/^\/(?:intl-[a-z-]+\/)?playlist\/([a-z0-9]{22})\/?$/i);
                if (url.hostname === 'open.spotify.com' && match) return spotifyUrl('playlist', match[1]);
                if (['spotify.link', 'spoti.fi'].includes(url.hostname) && /^\/[a-z0-9_-]+\/?$/i.test(url.pathname)) return `${url.origin}${url.pathname}`;
            }
        } catch (_) { /* Show the same input guidance for invalid links. */ }
        throw new Error('请粘贴 Spotify 公开歌单的分享链接');
    }
    function planImport(current, incoming) {
        const clean = library(incoming), merged = library(current), map = new Map(merged.tracks.map(t => [t.key, t]));
        let added = 0;
        clean.tracks.forEach(t => { if (!map.has(t.key)) added++; map.set(t.key, mergeTrack(map.get(t.key), t)); });
        merged.tracks = [...map.values()]; merged.liked = [...new Set([...merged.liked, ...clean.liked])];
        clean.playlists.forEach(p => {
            const old = merged.playlists.find(x => x.id === p.id);
            if (!old) merged.playlists.push(p);
            else if (p.spotifyId && old.spotifyId === p.spotifyId) {
                if (p.updatedAt >= old.updatedAt) Object.assign(old, p);
            } else old.keys = [...new Set([...old.keys, ...p.keys])];
        });
        return { library: library(merged), added, duplicates: clean.tracks.length - added, playlists: clean.playlists.length };
    }
    const escape = value => text(value, 150000).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    window.OVOMusicCore = { playbackEnabled, pausedMessage, text, mediaUrl, artistCredits, artistNameKey, track, mergeTrack, library, lrc, yrc, parseLink, parseSpotifyPlaylist, spotifyId, spotifyUrl, planImport, escape, platforms };
})();
