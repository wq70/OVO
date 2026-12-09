(function () {
    'use strict';
    const C = window.OVOMusicCore;
    const qijieMeting = { id: 'qijie-old', name: '祈杰 Meting', protocol: 'meting', url: 'https://api.qijieya.cn/meting/', sources: ['netease', 'tencent'] };
    const hycMeting = { ...qijieMeting, id: 'hyc-qijie', name: 'HYC 搜索 · 祈杰播放', sources: ['netease'], searchUrl: 'https://163.hyc.moe/' };
    const presets = [
        { id: 'qijie', name: 'Qijieya Enhanced', protocol: 'meting', url: 'https://musicapi.qijieya.cn/meting/', sources: ['netease'] },
        qijieMeting,
        hycMeting,
        { id: 'dream', name: 'DreamMeting', protocol: 'meting', url: 'https://music.3e0.cn/', sources: ['netease', 'tencent'], search: false },
        { id: 'jerry', name: 'JerryMusicAPI', protocol: 'netease', url: 'https://music-api.jerrynis.com/api/', sources: ['netease'] },
        { id: 'openmusic', name: 'OpenMusic', protocol: 'openmusic', url: 'https://meting.imlam.com/api', sources: ['netease', 'tencent', 'kugou', 'qishui'] },
        { id: 'gd', name: 'GD Studio', protocol: 'gd', url: 'https://music-api.gdstudio.xyz/api.php', sources: ['netease', 'tencent', 'kuwo', 'kugou', 'joox', 'bilibili'] },
        { id: 'ourcraft', name: 'Ourcraft', protocol: 'ourcraft', url: 'https://scriptnetease.vercel.app/api', sources: ['netease', 'kugou', 'kuwo'] },
        { id: 'yaohu', name: '妖狐酷我', protocol: 'yaohu', url: 'https://api.yaohud.cn/api/music/kuwo', sources: ['kuwo'], key: true, website: 'https://api.yaohud.cn/user/api-list?type=2' },
        { id: 'aiapi', name: 'AIAPI', protocol: 'aiapi', url: 'https://aiapi.vip/v1/', sources: ['netease', 'tencent', 'kuwo', 'kugou'], key: true, website: 'https://aiapi.vip/' }
    ];
    const spotifyProviders = Object.freeze([
        { id: 'apify', name: 'Apify', website: 'https://console.apify.com/settings/integrations', note: '免费套餐每月补额度，按返回的歌曲条数计量。' },
        { id: 'scrapesocial', name: 'ScrapeSocial', website: 'https://scrapesocial.ai/en/docs/spotify/spotify-search', note: '新账号有试用额度。服务商限制网页直连时，可自行开启转发。' },
        { id: 'socialfetch', name: 'Social Fetch', website: 'https://www.socialfetch.dev/platforms/spotify/search', note: '新账号有试用额度，用完后按服务商规则付费。' }
    ]);
    const spotifyStorageKey = 'ovo-music-spotify-settings';
    function spotifySettings() {
        try {
            const saved = JSON.parse(window.localStorage.getItem(spotifyStorageKey) || '{}');
            const keys = Object.fromEntries(spotifyProviders.map(({ id }) => [id, C.text(saved?.keys?.[id], 512).trim()]));
            const provider = spotifyProviders.some(p => p.id === saved?.provider) ? saved.provider : '';
            return { provider, keys, relay: saved?.relay ? spotifyRelayUrl(saved.relay) : '' };
        } catch (_) { return { provider: '', keys: {}, relay: '' }; }
    }
    function spotifyRelayUrl(value) {
        try {
            const url = new URL(value);
            const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
            if ((url.protocol === 'https:' || (local && url.protocol === 'http:')) && !url.username && !url.password && !url.search && !url.hash) {
                return url.href.replace(/\/+$/, '');
            }
        } catch (_) { /* Fall through to the input guidance. */ }
        throw new Error('请输入 HTTPS 转发地址，或本机 http://127.0.0.1 及端口');
    }
    function saveSpotifySettings({ provider, keys, relay }) {
        if (Object.values(keys).some(key => key && !/^[\x21-\x7e]{1,512}$/.test(key))) throw new Error('接口密钥不能包含空格、换行或中文字符');
        window.localStorage.setItem(spotifyStorageKey, JSON.stringify({ provider, keys, relay }));
    }
    function spotifyConfigured() {
        const settings = spotifySettings();
        return Boolean(settings.provider && settings.keys[settings.provider]);
    }
    const cache = new Map();
    const artistOperations = ['artist-search', 'artist-detail', 'artist-tracks', 'artist-credits'];
    function all() {
        const custom = db.musicSettings?.custom;
        return [...presets, ...(Array.isArray(custom) ? custom : []).filter(p => p && /^custom-/.test(p.id) && ['meting', 'netease', 'gd', 'openmusic'].includes(p.protocol) && Array.isArray(p.sources))];
    }
    const get = id => all().find(p => p.id === id) || presets[0];
    function selected(ids = db.musicSettings?.providers) {
        const byId = new Map(all().map(p => [p.id, p]));
        const choices = (Array.isArray(ids) ? [...new Set(ids)] : []).map(id => byId.get(id)).filter(Boolean);
        return choices.length ? choices : [get(db.musicSettings?.provider)];
    }
    function searchable(providers = selected()) {
        return providers.filter(p => p.search !== false);
    }
    function searchSources(providers) {
        const sources = [...new Set(searchable(providers).flatMap(p => p.sources))];
        if (spotifyConfigured()) sources.push('spotify');
        return sources;
    }
    function endpoint(p, type, id, source, page = 1) {
        if (type === 'search' && p === hycMeting) {
            const url = new URL(p.searchUrl);
            url.search = new URLSearchParams({ server: source, type, id: '0', keyword: id, page, limit: 30 });
            return url.href;
        }
        const base = C.mediaUrl(p.url, 'audio'); if (!base) throw new Error('音乐接口地址无效');
        const quality = db.musicSettings?.quality || 320;
        let u = new URL(base), args;
        if (p.protocol === 'netease') {
            const paths = { search: 'search', 'lyric-search': 'search', song: 'song/detail', playlist: 'playlist/detail', url: 'song/url', lrc: 'song/lyric',
                'artist-search': 'search', 'artist-detail': 'artist/detail', 'artist-tracks': 'artist/top/song', 'artist-credits': 'song/detail' };
            u = new URL(paths[type], base.replace(/\/?$/, '/'));
            args = ['search', 'lyric-search', 'artist-search'].includes(type) ? { keywords: id, limit: 30, offset: (page - 1) * 30 } : { [['song', 'artist-credits'].includes(type) ? 'ids' : 'id']: id };
            if (type === 'lyric-search') args.type = 1006;
            if (type === 'artist-search') args.type = 100;
        } else if (p.protocol === 'gd') args = { types: type === 'lrc' ? 'lyric' : type, source, ...(type === 'search' ? { name: id, count: 30, pages: page } : { id }), br: quality, size: 500 };
        else if (p.protocol === 'yaohu') args = { action: type === 'search' ? 'so' : 'song', ...(type === 'search' ? { msg: id, g: 30 } : { id }), size: quality >= 740 ? 'lossless' : 'SQ' };
        else if (p.protocol === 'aiapi') {
            u = new URL(({ search: 'search', playlist: 'getMusicList', url: 'musicUrl' })[type] || 'musicUrl', base.replace(/\/?$/, '/'));
            args = { type: ({ netease: 'wy', tencent: 'qq', kuwo: 'kw', kugou: 'kg' })[source], ...(type === 'search' ? { text: id, page, size: 30 } : { id }), info: true };
        } else args = { server: source, type, id, limit: 30, page, br: quality, ...(p.protocol === 'openmusic' ? { quality: quality >= 740 ? 'lossless' : quality <= 128 ? 'standard' : 'exhigh' } : {}), ...(p.protocol === 'ourcraft' ? { json: 1 } : {}) };
        if (p.key) { const key = db.musicSecrets?.[p.id]; if (!key) throw new Error(`${p.name} 需要填写 API Key`); args.key = key; }
        Object.entries(args).forEach(([k, v]) => u.searchParams.set(k, v)); return u.href;
    }
    async function request(url, signal, json = true, init, timeout = 10000) {
        const controller = new AbortController();
        const abort = () => controller.abort(signal?.reason);
        if (signal?.aborted) abort(); else signal?.addEventListener('abort', abort, { once: true });
        const timer = setTimeout(() => controller.abort(), timeout);
        try {
            const response = await fetch(url, { referrerPolicy: 'no-referrer', ...init, signal: controller.signal, credentials: 'omit' });
            if (!response.ok) { const error = new Error(`接口返回 ${response.status}`); error.status = response.status; throw error; }
            const text = await response.text();
            if (text.length > 8000000) throw new Error('接口返回内容过大');
            if (/^\s*</.test(text)) throw new Error('接口返回网页或访问验证，请更换音乐服务');
            if (!json) return text;
            try { return JSON.parse(text); } catch (_) { throw new Error('接口没有返回有效的音乐数据'); }
        } catch (e) {
            if (signal?.aborted) throw new DOMException('已取消', 'AbortError');
            if (e.name === 'AbortError') throw new Error('音乐服务响应超时');
            if (e instanceof TypeError) throw new Error('无法连接音乐服务，可能受网络或跨域限制');
            throw e;
        } finally { clearTimeout(timer); signal?.removeEventListener('abort', abort); }
    }
    function normalize(raw, p, source) {
        const ref = (() => { try { return new URL(raw.url || '', p.url).searchParams.get('id'); } catch (_) { return ''; } })();
        const id = raw.id ?? raw.rid ?? raw.songmid ?? ref;
        const rawArtists = raw.ar ?? raw.artists ?? raw.artist ?? raw.author ?? raw.singer;
        const artists = C.artistCredits(rawArtists);
        const artist = Array.isArray(rawArtists) ? artists.map(a => a.name).join(' / ') : rawArtists;
        const album = raw.album ?? raw.al;
        const artworkId = C.text(raw.pic_id, 200).trim();
        let cover = [raw.pic, raw.picture, raw.cover, raw.coverUrl, raw.picUrl, raw.pic_url, raw.album?.picUrl, raw.al?.picUrl]
            .map(value => C.mediaUrl(typeof value === 'string' && value.startsWith('//') ? 'https:' + value : value)).find(Boolean);
        if (p === hycMeting && cover?.startsWith('http://163.hyc.moe/')) cover = 'https://' + cover.slice('http://'.length);
        if (!cover && source === 'netease' && /^[1-9]\d{0,19}$/.test(artworkId)) {
            cover = endpoint(get('qijie-old'), 'pic', artworkId, source);
        }
        return C.track({ id, platform: source, name: raw.name || raw.title || raw.songname, artist, artists, album: typeof album === 'object' ? album?.name : album,
            cover,
            duration: raw.dt ? raw.dt / 1000 : raw.duration ? (p.protocol === 'netease' ? raw.duration / 1000 : raw.duration) : 0,
            picId: raw.pic_id || id, lyricId: raw.lyric_id || id, provider: p.id });
    }
    function list(data) {
        if (Array.isArray(data)) return data;
        return data?.result?.songs || data?.songs || data?.playlist?.tracks || data?.data?.songs || data?.data?.list || data?.data?.tracks || (Array.isArray(data?.data) ? data.data : []);
    }
    const isNeteaseId = value => /^[1-9]\d{0,19}$/.test(value);
    const canLoadComments = track => track?.platform === 'netease' && isNeteaseId(track.id);
    function commentAuthor(user) {
        const name = C.text(user?.nickname, 120).trim() || '匿名听众';
        const url = C.mediaUrl(user?.avatarUrl);
        const avatar = /^https?:\/\/[^/?#]+\.music\.126\.net\//i.test(url) ? url.replace(/^http:/i, 'https:') : '';
        return { name, avatar };
    }
    function normalizeComments(rows) {
        return rows.flatMap(row => {
            const content = C.text(row?.content, 4000).trim();
            if (!content) return [];
            const quotes = Array.isArray(row.beReplied) ? row.beReplied.slice(0, 10).filter(Boolean).map(quote => ({
                ...commentAuthor(quote.user), content: C.text(quote.content, 4000).trim()
            })) : [];
            return [{
                ...commentAuthor(row.user), id: C.text(row.commentId, 30), content, quotes,
                likes: Number.isSafeInteger(row.likedCount) && row.likedCount >= 0 ? row.likedCount : null,
                time: Number.isSafeInteger(row.time) && row.time > 0 && row.time <= 8640000000000000 ? row.time : null
            }];
        });
    }
    async function loadComments(track, { sort = 'hot', signal, offset = 0, before } = {}) {
        if (!canLoadComments(track)) throw new Error('这首歌暂不支持查看评论');
        const hot = sort === 'hot';
        const url = new URL(hot ? 'comment/hot' : 'comment/music', get('jerry').url);
        url.search = new URLSearchParams({ id: track.id, limit: 20, offset });
        if (hot) url.searchParams.set('type', '0');
        else if (offset >= 5000 && before) url.searchParams.set('before', before);
        const data = await request(url.href, signal);
        const rows = hot ? data?.hotComments : data?.comments;
        if (data?.code !== 200 || !Array.isArray(rows)) throw new Error('音乐服务返回了无效的评论');
        return {
            items: normalizeComments(rows),
            offset: offset + rows.length,
            before: rows.at(-1)?.time,
            more: (hot ? data.hasMore : data.more) === true && rows.length > 0
        };
    }
    function normalizeArtist(raw) {
        const [artist] = C.artistCredits([raw]);
        if (!artist || !isNeteaseId(artist.id)) return null;
        const cover = [raw.cover, raw.picUrl, raw.img1v1Url, raw.avatar].map(value => C.mediaUrl(value)).find(Boolean) || '';
        const aliases = [...(Array.isArray(raw.alias) ? raw.alias : []), ...(Array.isArray(raw.transNames) ? raw.transNames : []), raw.trans]
            .map(value => C.text(value, 120).trim()).filter(Boolean);
        return { ...artist, cover, aliases: [...new Set(aliases)] };
    }
    function matchesArtist(artist, query) {
        const key = C.artistNameKey(query);
        return [artist.name, ...(artist.aliases || [])].some(name => C.artistNameKey(name).includes(key));
    }
    function artistResults(data, query, page, direct = false) {
        const result = data?.result;
        if (data?.code !== 200 || !result) throw new Error(data?.message || data?.msg || '歌手搜索暂时不可用');
        const rows = result.artists || [];
        const artists = rows.map(normalizeArtist).filter(artist => artist && (direct || matchesArtist(artist, query)));
        if (rows.length && !artists.length) throw new Error('音乐服务返回了与关键词不匹配的歌手结果');
        return { artists, more: result.hasMore ?? (result.artistCount > page * 30) };
    }
    function normalizeCollection(raw) {
        const id = C.text(raw?.id, 20);
        const name = C.text(raw?.name, 200).trim();
        if (!isNeteaseId(id) || !name) return null;
        return { id, name, cover: C.mediaUrl(raw.cover), byline: C.text(raw.byline, 200), description: C.text(raw.description, 1000),
            count: Number.isSafeInteger(raw.count) && raw.count >= 0 ? raw.count : null };
    }
    function requestCatalog(kind, operation, data, signal) {
        const base = C.mediaUrl(window.OVO_PUBLIC_BACKGROUND_URL, 'audio');
        if (!base) throw new Error('音乐搜索服务地址暂未配置');
        const url = new URL(base);
        url.pathname = url.pathname.replace(/\/$/, '') + `/public/music/${kind}/${operation}`;
        url.search = url.hash = '';
        return request(url.href, signal, true, {
            method: 'POST', referrerPolicy: 'origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
        });
    }
    async function searchCatalog(kind, query, { signal, page = 1 } = {}) {
        try {
            const data = await requestCatalog(kind, 'search', { keywords: query, page }, signal);
            if (kind === 'artists') {
                const result = artistResults(data, query, page, true);
                return { entries: result.artists, more: result.more };
            }
            if (data?.code !== 200 || !Array.isArray(data.result?.[kind])) throw new Error('音乐搜索服务返回了无效结果');
            return { entries: data.result[kind].map(normalizeCollection).filter(Boolean), more: data.result.hasMore === true };
        } catch (error) {
            if (kind !== 'artists' || error.name === 'AbortError') throw error;
            const result = await run('artist-search', query, 'netease', { signal, page });
            return { entries: result.artists, more: result.more, incomplete: result.incomplete };
        }
    }
    async function loadCollection(kind, id, { signal, page = 1 } = {}) {
        const data = await requestCatalog(kind, 'detail', { id, page }, signal);
        const entry = normalizeCollection(data?.entry);
        if (entry?.id !== id || !Array.isArray(data.tracks)) throw new Error('音乐服务返回了无效的曲目列表');
        const tracks = data.tracks.map(row => normalize(row, get('jerry'), 'netease')).filter(Boolean).map(track => ({ ...track, provider: '' }));
        return { entry, tracks, more: data.more === true };
    }
    function lyricMatch(raw, query) {
        const plain = value => value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
        const phrase = plain(query);
        if (!phrase) return '';
        const lines = C.text(raw?.lyrics?.txt ?? raw?.lyrics, 150000).split(/\r?\n/).map(line => line.trim()).filter(Boolean);
        const comparable = lines.map(plain);
        const index = comparable.findIndex(line => line.includes(phrase));
        if (index >= 0) return lines[index].slice(0, 200);
        const pair = comparable.findIndex((line, i) => i + 1 < lines.length && (line + comparable[i + 1]).includes(phrase));
        return pair >= 0 ? `${lines[pair]} / ${lines[pair + 1]}`.slice(0, 200) : '';
    }
    function spotifyTrack(row) {
        if (!row) return null;
        const album = row.albumOfTrack || row.album;
        const credits = Array.isArray(row.artists) ? row.artists.map(artist => artist?.profile?.name || artist?.displayName || artist?.name || artist) : [];
        const duration = typeof row.duration_text === 'string' && /^\d+(?::\d\d){1,2}$/.test(row.duration_text)
            ? row.duration_text.split(':').reduce((total, part) => total * 60 + Number(part), 0) : 0;
        const name = C.text(row.title || row.name, 250).trim();
        if (!name) return null;
        return C.track({ platform: 'spotify', id: row.trackId || row.id || row.uri?.split?.(':').at(-1), name,
            artist: Array.isArray(row.artists) ? credits.filter(value => typeof value === 'string').join(', ') : row.artist,
            album: typeof album === 'string' ? album : album?.title || album?.name,
            cover: row.coverUrl || row.image_url || row.images?.[0]?.url || album?.coverArtUrl || album?.coverArt?.sources?.[0]?.url || album?.images?.[0]?.url,
            duration: Number(row.durationMs ?? row.duration_ms ?? row.duration?.totalMilliseconds ?? 0) / 1000 || duration });
    }
    async function searchSpotify(query, signal) {
        const { provider, keys, relay } = spotifySettings();
        const key = keys[provider];
        if (!key) throw new Error('请先在音乐设置里选择 Spotify 搜索服务并填写自己的密钥');
        query = C.text(query, 120).trim();
        if (!query) return { tracks: [], more: false };
        let url, init, timeout;
        if (provider === 'apify') {
            url = new URL('https://api.apify.com/v2/actors/omkar-cloud~spotify-scraper/run-sync-get-dataset-items?timeout=55&maxTotalChargeUsd=0.05');
            init = { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({ searchQueries: [query], searchType: 'tracks', maxResultsPerQuery: 20, scrapeDetails: false }) };
            timeout = 62000;
        } else if (provider === 'scrapesocial' && relay) {
            url = new URL(`${relay}/public/music/spotify/search`);
            init = { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ query }) };
            timeout = 15000;
        } else {
            url = new URL(provider === 'socialfetch' ? 'https://api.socialfetch.dev/v1/spotify/search' : 'https://api.scrapesocial.ai/v1/spotify/search');
            url.searchParams.set('query', query);
            if (provider === 'scrapesocial') url.searchParams.set('type', 'tracks');
            init = { headers: { 'x-api-key': key } };
        }
        let data;
        try {
            data = await request(url, signal, true, { ...init, redirect: 'error', cache: 'no-store' }, timeout);
        } catch (error) {
            if ([401, 403].includes(error.status)) throw new Error('搜索服务拒绝访问，请检查密钥和权限');
            if ([402, 429].includes(error.status)) throw new Error('搜索额度不足或请求过快，请到服务官网检查额度');
            if (provider === 'scrapesocial' && !relay && !error.status && error.name !== 'AbortError') throw new Error('ScrapeSocial 无法从网页直连。可在音乐设置中填写可信的转发地址');
            throw error;
        }
        const rows = provider === 'apify' ? data : provider === 'socialfetch' ? data?.data?.tracks : data?.tracks ?? data?.data?.tracks;
        if (data?.success === false || !Array.isArray(rows)) throw new Error('搜索服务没有返回有效的歌曲列表');
        return { tracks: rows.slice(0, 20).map(spotifyTrack).filter(Boolean), more: false };
    }
    async function loadSpotifyPlaylist(input, signal) {
        const link = C.parseSpotifyPlaylist(input);
        const url = new URL('https://playlistout-api.lengxiqwq.com/api/v1/playlist');
        url.search = new URLSearchParams({ platform: 'spotify', url: link });
        const response = await request(url, signal, true, { redirect: 'error' }, 30000);
        const data = response?.data;
        if (!response?.success || data?.platform !== 'spotify' || !C.spotifyId(data.id) || !Array.isArray(data.tracks) || data.tracks.length > 3000) {
            throw new Error('无法读取这个歌单，请确认分享链接可以公开访问');
        }
        const tracks = data.tracks.map(spotifyTrack).filter(Boolean);
        if (!tracks.length) throw new Error('这个歌单没有可导入的歌曲');
        const reported = Math.max(tracks.length, Number(data.trackCount) || 0);
        return { id: data.id, name: C.text(data.name, 100) || 'Spotify 歌单', cover: C.mediaUrl(data.coverUrl), tracks,
            total: reported, partial: data.retrieval?.mode === 'partial' || data.tracks.length !== tracks.length || reported > tracks.length };
    }
    async function matchSpotifyTrack(track, signal) {
        const normal = value => C.text(value).normalize('NFKC').toLowerCase().trim().replace(/\s+/g, ' ');
        if (!track.duration || !track.album || track.artist === '未知歌手') return null;
        const same = candidate => candidate.duration && Math.abs(candidate.duration - track.duration) <= 4
            && ['name', 'artist', 'album'].every(field => normal(candidate[field]) === normal(track[field]));
        const stored = db.musicLibrary.tracks.find(item => !['spotify', 'local'].includes(item.platform) && same(item));
        if (stored) return stored;
        const sources = [...new Set([...db.musicSettings.sources, ...searchSources()])].filter(source => source !== 'spotify').slice(0, 3);
        for (const source of sources) {
            if (signal.aborted) return null;
            try {
                const result = await run('search', `${track.name} ${track.artist}`, source, { signal });
                const match = result.tracks.find(same);
                if (match) return match;
            } catch (_) { /* Try the other available OVO catalogs. */ }
        }
        return null;
    }
    function candidates(source, operation, preferred) {
        const settings = db.musicSettings;
        if (artistOperations.includes(operation) && source !== 'netease') throw new Error('该曲库暂不支持歌手资料');
        if ((operation === 'lyric-search' || artistOperations.includes(operation)) && source === 'netease') {
            return [...new Set([...selected().filter(p => p.protocol === 'netease' && p.sources.includes(source)), get('jerry')])];
        }
        if (operation === 'search') {
            const choices = searchable().filter(p => p.sources.includes(source));
            if (!choices.length) throw new Error('所选音乐服务不支持搜索这个曲库');
            return choices;
        }
        const playbackProvider = p => p === hycMeting ? qijieMeting : p;
        const primary = playbackProvider(get(preferred || settings?.provider));
        let choices = [primary];
        if (settings?.fallback !== false) {
            if (source === 'netease' && operation === 'url') {
                const backups = [get('qijie-old'), get('gd')];
                choices = !preferred && ['qijie', 'jerry'].includes(primary.id) ? [...backups, primary] : [primary, ...backups];
            } else if (source === 'netease' && ['playlist', 'song'].includes(operation)) {
                choices = !preferred && primary.id === 'qijie' ? [get('jerry'), primary] : [primary, get('jerry')];
            }
            if (operation === 'url') choices.push(...selected().filter(p => !p.key || db.musicSecrets?.[p.id]).map(playbackProvider));
            choices.push(...all().filter(p => !p.key && p.id !== 'jerry').map(playbackProvider));
        }
        choices = [...new Set(choices)].filter(p => p.sources.includes(source) && !(p.protocol === 'gd' && ['playlist', 'song'].includes(operation)));
        if (!choices.length) throw new Error('所选音乐服务不支持这个曲库或操作，请切换服务');
        return choices.slice(0, 4);
    }
    async function run(type, id, source, options = {}) {
        if (source === 'spotify' && type === 'search') return searchSpotify(id, options.signal);
        const choices = options.only ? [get(options.provider)] : candidates(source, type, options.provider), failures = [];
        const emptyProviders = [];
        let emptySearch;
        for (const p of choices) {
            if (options.signal?.aborted) throw new DOMException('已取消', 'AbortError');
            try {
                const url = endpoint(p, type, id, source, options.page || 1);
                const cached = cache.get(url);
                if (cached && cached.until > Date.now() && type !== 'url') return cached.value;
                let data;
                if (type === 'url' && p.protocol === 'meting') return { url, provider: p.id, quality: '', direct: true };
                data = await request(url, options.signal, type !== 'lrc' || ['netease', 'gd'].includes(p.protocol));
                let value;
                if (type === 'artist-search') {
                    value = artistResults(data, id, options.page || 1);
                    if (!value.artists.length) { emptySearch ??= value; continue; }
                } else if (type === 'artist-detail') {
                    value = normalizeArtist(data?.data?.artist || data?.artist);
                    if (value?.id !== String(id)) throw new Error('暂未获取到歌手资料');
                } else if (type === 'url') {
                    const v = (Array.isArray(data?.data) ? data.data[0] : data?.data) || (Array.isArray(data) ? data[0] : data);
                    const audio = C.mediaUrl(v?.url || v?.vipmusic?.url, 'audio');
                    if (!audio) throw new Error('未获取到播放地址');
                    value = { url: audio, provider: p.id, quality: String(v.quality || v.br || v.bitrate || ''), trial: !!v.freeTrialInfo || v.trial === true || v.kind === 'preview' || v.isFreeTrial === true };
                } else if (type === 'lrc') {
                    value = {
                        lyric: typeof data === 'string' ? data : data?.lrc?.lyric || data?.lyric || data?.data?.lyric || '',
                        translation: data?.tlyric?.lyric || data?.tlyric || '',
                        wordLyric: data?.yrc?.lyric || data?.data?.yrc?.lyric || '',
                        inlineTranslation: p.protocol === 'meting' && typeof data === 'string'
                    };
                } else {
                    const hycSearch = p === hycMeting && type === 'search';
                    const rows = list(data);
                    const items = [], matches = {};
                    for (const row of rows) {
                        const track = row && normalize(row, p, source);
                        if (!track || (hycSearch && !isNeteaseId(track.id))) continue;
                        items.push(track);
                        if (type === 'lyric-search') matches[track.key] = lyricMatch(row, id);
                    }
                    const emptyArtistTracks = type === 'artist-tracks' && data?.code === 200 && Array.isArray(data.songs) && data.songs.length === 0;
                    if (!items.length && !emptyArtistTracks) {
                        if (['search', 'lyric-search'].includes(type) && !rows.length && (data?.code === 200 || Array.isArray(data))) {
                            emptySearch ??= { tracks: [], provider: p.id, total: 0 };
                            if (type === 'search') emptyProviders.push(p.name);
                            continue;
                        }
                        throw new Error(data?.message || data?.msg || '没有获取到歌曲，请检查链接、ID 或音乐服务');
                    }
                    value = { tracks: items, provider: p.id, total: data?.result?.songCount || data?.playlist?.trackCount || items.length, name: C.text(data?.playlist?.name || data?.data?.name || '', 100) };
                    if (hycSearch) value.more = rows.length >= 30;
                    if (type === 'lyric-search') {
                        value.matches = matches;
                        value.more = data?.result?.hasMore ?? (data?.result?.songCount != null ? value.total > (options.page || 1) * 30 : items.length >= 30);
                    }
                }
                if (type !== 'url') { if (cache.size > 100) cache.delete(cache.keys().next().value); cache.set(url, { value, until: Date.now() + 180000 }); }
                return value;
            } catch (e) { if (e.name === 'AbortError') throw e; failures.push(`${p.name}：${e.message}`); }
        }
        if (emptySearch) return {
            ...emptySearch,
            ...(emptyProviders.length ? { emptyProviders } : {}),
            ...(failures.length ? { incomplete: true } : {})
        };
        throw new Error(failures.join('；').slice(0, 450));
    }
    function canLoadArtwork(track) {
        return track?.platform === 'netease' && isNeteaseId(track.id);
    }
    async function artwork(tracks) {
        const ids = new Set(tracks.filter(canLoadArtwork).map(t => t.id));
        const covers = [];
        const providers = [...new Set([...selected().filter(p => p.protocol === 'netease' && p.sources.includes('netease')), get('jerry')])];
        for (const provider of providers) {
            if (!ids.size) break;
            try {
                const result = await run('song', [...ids].join(','), 'netease', { provider: provider.id, only: true });
                for (const track of result.tracks) if (track.cover && ids.delete(track.id)) covers.push(track);
            } catch (_) { /* The next metadata service can still supply the covers. */ }
        }
        return covers;
    }
    window.MusicProviders = { presets, all, get, selected, searchSources, endpoint, normalize, run, candidates, request, canLoadArtwork, artwork, searchCatalog, loadCollection, matchesArtist, isNeteaseId, canLoadComments, loadComments,
        spotifyProviders, spotifySettings, saveSpotifySettings, spotifyRelayUrl, loadSpotifyPlaylist, matchSpotifyTrack };
})();
