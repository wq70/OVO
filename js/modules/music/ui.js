(function () {
    'use strict';
    const C = window.OVOMusicCore, L = window.MusicLibrary, P = window.MusicProviders, player = window.MusicPlayer, e = C.escape;
    const platforms = { netease: '网易云', tencent: 'QQ 音乐', kuwo: '酷我', kugou: '酷狗', qishui: '汽水音乐', joox: 'JOOX', bilibili: '哔哩哔哩', local: '本地', spotify: 'Spotify' };
    const playbackModes = { order: '顺序播放', loop: '列表循环', one: '单曲循环', shuffle: '随机播放' };
    const floatingPlayerStyles = { bar: '长条小窗', cd: 'CD 唱片' };
    const lyricFonts = {
        default: { label: '默认字体', family: '' },
        sans: { label: '黑体', family: '"Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", "Heiti SC", sans-serif' },
        serif: { label: '宋体', family: 'SimSun, "Songti SC", "Noto Serif CJK SC", serif' },
        kai: { label: '楷体', family: 'KaiTi, "Kaiti SC", STKaiti, serif' }
    };
    const lyricFontFamily = 'OVOMusicLyricCustom';
    const lyricFontFormats = ['.ttf', '.otf', '.woff', '.woff2'];
    const lyricStyleFields = {
        'music-lyric-font': 'font', 'music-lyric-color': 'color', 'music-lyric-transparent': 'transparent',
        'music-lyric-two-lines': 'twoLines', 'music-lyric-second-line': 'secondLine',
        'music-lyric-karaoke': 'karaoke', 'music-lyric-show-close': 'showClose'
    };
    const lyricSecondLineOptions = { next: '下一句歌词', translation: '当前句翻译' };
    const lyricSize = { min: 12, max: 32, default: 17 };
    const validLyricSize = value => Number.isInteger(value) && value >= lyricSize.min && value <= lyricSize.max;
    const paths = {
        home: '<path d="m3 10 9-7 9 7v11h-6v-7H9v7H3z"/>', search: '<circle cx="10.5" cy="10.5" r="7.5"/><path d="m16 16 5 5"/>', library: '<path d="M4 3v18M9 3v18m5-17 6 16M14 4l3-1 6 16-3 1z"/>', back: '<path d="m15 5-7 7 7 7"/>', down: '<path d="m5 9 7 7 7-7"/>', close: '<path d="m6 6 12 12M6 18 18 6"/>', more: '<circle cx="4" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="20" cy="12" r="1"/>', play: '<path d="m8 4 13 8-13 8z" fill="currentColor" stroke="none"/>', pause: '<path d="M7 4h4v16H7zm7 0h4v16h-4z" fill="currentColor" stroke="none"/>', next: '<path d="m4 5 11 7-11 7zM19 5v14"/>', previous: '<path d="m20 5-11 7 11 7zM5 5v14"/>', heart: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z"/>', check: '<circle cx="12" cy="12" r="9"/><path d="m7 12 3 3 7-7"/>', plus: '<circle cx="12" cy="12" r="9"/><path d="M12 7v10M7 12h10"/>', add: '<path d="M12 4v16M4 12h16"/>', settings: '<path d="M4 7h16M4 17h16"/><circle cx="8" cy="7" r="3" fill="var(--music-bg)"/><circle cx="16" cy="17" r="3" fill="var(--music-bg)"/>', history: '<path d="M3 5v5h5M3 10a9 9 0 1 1 1 7M12 7v5l3 2"/>', queue: '<path d="M3 5h18M3 11h11M3 17h8m8-7v10m-3-3 3 3 3-3"/>', shuffle: '<path d="m3 5 14 14h4m-4-4 4 4-4 3M3 19l5-5m5-5 4-4h4m-4-3 4 3-4 4"/>', repeat: '<path d="m17 2 4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4m14-1v2a3 3 0 0 1-3 3H3"/>', together: '<path d="M3 14v-3a9 9 0 0 1 18 0v3M3 12h4v8H3zm14 0h4v8h-4z"/>', share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m9 11 6-4M9 13l6 4"/>', folder: '<path d="M3 6h7l2 3h9v12H3z"/>', download: '<path d="M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4"/>', upload: '<path d="M12 16V4m-5 5 5-5 5 5M4 17v4h16v-4"/>', link: '<path d="m10 13 4-4m-6 6-2 2a4 4 0 0 1-6-6l5-5a4 4 0 0 1 6 0m2 2 2-2a4 4 0 0 1 6 6l-5 5a4 4 0 0 1-6 0"/>', sun: '<circle cx="12" cy="12" r="4"/><path d="M12 1v2m0 18v2M1 12h2m18 0h2M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2"/>', moon: '<path d="M21 13A9 9 0 0 1 11 3a9 9 0 1 0 10 10Z"/>', music: '<path d="M9 18V5l12-2v13M9 5l12-2"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>', volume: '<path d="M3 9h4l5-5v16l-5-5H3zm13-2a7 7 0 0 1 0 10m3-13a11 11 0 0 1 0 16"/>', timer: '<circle cx="12" cy="14" r="8"/><path d="M9 2h6m-3 0v4m0 3v5l3 2"/>', chat: '<path d="M21 11a9 9 0 0 1-9 9H4l-2 2 1-8a9 9 0 1 1 18-3Z"/>', edit: '<path d="m14 4 6 6M3 21l5-1L22 6l-5-5L3 15z"/>', up: '<path d="m5 15 7-7 7 7"/>', trash: '<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/>', expand: '<path d="M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6"/>'
    };
    paths.repeatOne = paths.repeat + '<path d="m11 10 2-1v6"/>';
    const icon = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || paths.music}</svg>`;
    const ib = (name, action, label, attrs = '') => `<button type="button" class="sp-icon" data-music-action="${action}" aria-label="${e(label)}" ${attrs}>${icon(name)}</button>`;
    const fallback = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><rect width="300" height="300" fill="#747b73"/><path d="M130 190V85l80-15v100M130 100l80-15" fill="none" stroke="#eee" stroke-width="12"/><circle cx="110" cy="192" r="23" fill="#eee"/><circle cx="190" cy="173" r="23" fill="#eee"/></svg>');
    const img = (url, cls = '', alt = '', key = '') => `<img src="${e(C.mediaUrl(url) || fallback)}" class="${cls}" alt="${e(alt)}" loading="lazy" draggable="false"${key ? ` data-music-cover="${e(key)}"` : ''}>`;
    const format = value => { const seconds = Math.max(0, Math.floor(value || 0)); return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`; };
    let root, initialized = false, popular = [], homeLoading = false, homeError = '', searchController, importPlan = null, importOnline = null, sheetReturn = null, floating, lastFocus;
    let floatingDismissed = false, floatingPosition;
    let floatingHandle, floatingControls, floatingCloseWatcher;
    let floatingSongMarkup = '', floatingStyleSaving = false;
    let floatingLyrics, floatingLyricLine, floatingLyricSecondLine, floatingLyricSizeHandle, floatingLyricFrame = 0, floatingLyricContent;
    let floatingLyricTranslations;
    let importedLyricFont, lyricFontDialog, changingLyricFont = false;
    let karaokeColorPicker;
    const defaultKaraokeColor = '#ffd45b';
    let togetherClock, togetherCloseWatcher, musicReturn, sharedTrackMarkup;
    let providerDraft = [], pickerCloseWatcher, submittedQuery = '', detailPage;
    let comments, commentHistoryPending = false;
    const searchGroups = new Map();
    const pendingArtwork = new Map(), artworkAttempts = new Map();
    let artworkTimer;
    const ui = { page: 'home', list: 'recent', query: '', searchMode: 'songs', filter: 'all', player: false, lyrics: false, translating: true, follow: true, together: null, playlistFirst: '' };
    const $ = s => root.querySelector(s);
    const playerSongMenu = '#music-player [data-music-action="song-menu"]';
    const translationLabel = () => ui.translating ? '隐藏翻译' : '显示翻译';
    const toast = message => { window.showToast?.(message); if ($('#music-live')) $('#music-live').textContent = message; };
    const tracks = keys => keys.map(L.find).filter(Boolean);
    function trackImage(track, cls, alt) {
        const stored = track && L.find(track.key);
        return img((stored || track)?.cover, cls, alt, P.canLoadArtwork(stored) ? stored.key : '');
    }
    function refreshArtwork(event) {
        const image = event.target;
        if (image.tagName !== 'IMG') return;
        const src = image.getAttribute('src');
        if (event.type === 'error' && src !== fallback) image.src = fallback;
        if (event.type === 'load' && src !== fallback) return;
        const track = image.dataset.musicCover && L.find(image.dataset.musicCover);
        if (!P.canLoadArtwork(track) || track.cover !== (src === fallback ? '' : src)) return;
        const attempt = artworkAttempts.get(track.key);
        if (attempt?.cover === track.cover && attempt.until > Date.now()) return;
        if (artworkAttempts.size >= 1000) artworkAttempts.delete(artworkAttempts.keys().next().value);
        artworkAttempts.set(track.key, { cover: track.cover, until: Date.now() + 180000 });
        pendingArtwork.set(track.key, { ...track });
        if (artworkTimer === undefined) artworkTimer = setTimeout(loadArtwork, 40);
    }
    async function loadArtwork() {
        const requested = new Map([...pendingArtwork].slice(0, 30));
        for (const key of requested.keys()) pendingArtwork.delete(key);
        try {
            const covers = await P.artwork([...requested.values()]);
            for (const track of L.updateArtwork(covers, requested)) {
                const selector = `[data-music-cover="${CSS.escape(track.key)}"]`;
                for (const host of [root, floating]) host.querySelectorAll(selector).forEach(image => { image.src = track.cover; });
                if (track.key === player.current()?.key) player.ownMedia();
            }
        } finally {
            artworkTimer = pendingArtwork.size ? setTimeout(loadArtwork, 40) : undefined;
        }
    }
    function avatar(character) { return character?.avatar ? img(character.avatar, 'music-avatar', character.realName || character.name) : `<span class="sp-avatar">${e((character?.realName || character?.name || '我').slice(0, 1))}</span>`; }
    function titleBar(title, buttons = '') { return `<header class="sp-header">${ib('back', 'exit', '返回桌面')}<h1>${e(title)}</h1><div class="sp-header-actions">${buttons}</div></header>`; }
    function coverCard(t) { return `<button type="button" class="sp-album" data-music-key="${e(t.key)}">${trackImage(t, '', t.name)}<strong>${e(t.name)}</strong><small>${e(t.artist)}</small></button>`; }
    function row(t, options = {}) {
        return `<div class="sp-track ${player.current()?.key === t.key ? 'current' : ''}">${trackImage(t)}<button type="button" class="sp-track-name" data-music-key="${e(t.key)}"><strong>${e(t.name)}</strong><small>${e(t.artist)}${t.album ? ' · ' + e(t.album) : ''}${['local', 'spotify'].includes(t.platform) ? ' · ' + platforms[t.platform] : ''}</small>${options.match ? `<small class="music-lyric-match">${e(options.match)}</small>` : ''}</button>${t.platform === 'spotify' ? spotifyTrackLink(t, true) : ''}${options.queue ? `${ib('up', 'queue-up', '上移', `data-index="${options.index}"`)}${ib('close', 'queue-remove', '移出队列', `data-index="${options.index}"`)}` : ib('more', 'song-menu', '歌曲操作', `data-key="${e(t.key)}"`)}</div>`;
    }
    function externalLink(url, label, classes = 'music-external-link') {
        return `<a class="${classes}" href="${e(url)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
    }
    function spotifyTrackLink(track, compact = false) {
        const url = C.spotifyUrl('track', track.id);
        return compact ? `<a class="sp-icon music-external-icon" href="${url}" target="_blank" rel="noopener noreferrer" aria-label="在 Spotify 打开 ${e(track.name)}">${icon('link')}</a>` : externalLink(url, '在 Spotify 打开原曲');
    }
    const empty = (message, action = '', label = '') => `<div class="music-empty">${icon('music')}<p>${e(message)}</p>${action ? `<button type="button" class="sp-primary" data-music-action="${action}">${e(label)}</button>` : ''}</div>`;
    function listInfo() {
        const d = L.data(), p = d.playlists.find(p => p.id === ui.list);
        return p || { id: ui.list, name: ({ liked: '已点赞的歌曲', recent: '最近播放', local: '本地歌曲', popular: '热播歌曲' })[ui.list] || '音乐', keys: ui.list === 'liked' ? d.liked : ui.list === 'local' ? d.tracks.filter(t => t.platform === 'local').map(t => t.key) : ui.list === 'popular' ? popular.map(t => t.key) : d.recent };
    }
    function renderHome() {
        const d = L.data(), recent = tracks(d.recent), picks = recent.length ? recent : popular;
        const shortcuts = d.playlists.slice(0, 5).map(p => ({ name: p.name, cover: p.cover, track: L.find(p.keys[0]), id: p.id }));
        for (const t of picks) if (shortcuts.length < 5) shortcuts.push({ name: t.name, track: t, key: t.key });
        const hour = new Date().getHours(), greeting = hour < 6 ? '夜深了' : hour < 12 ? '早上好' : hour < 18 ? '下午好' : '晚上好';
        return titleBar(greeting, `${ib('history', 'recent', '最近播放')}${ib(db.musicSettings.theme === 'light' ? 'moon' : 'sun', 'theme', '切换日夜外观')}${ib('settings', 'settings', '音乐设置')}`)
            + `<div class="sp-pills"><button type="button" class="sp-pill ${ui.filter === 'all' ? 'active' : ''}" data-home-filter="all">全部</button><button type="button" class="sp-pill ${ui.filter === 'music' ? 'active' : ''}" data-home-filter="music">音乐</button><button type="button" class="sp-pill ${ui.filter === 'playlists' ? 'active' : ''}" data-home-filter="playlists">歌单</button></div>`
            + `<div class="sp-quick-grid"><button type="button" class="sp-quick" data-music-list="liked"><span class="sp-liked-art">${icon('heart')}</span><strong>已点赞的歌曲</strong></button>${shortcuts.map(s => `<button type="button" class="sp-quick" ${s.key ? `data-music-key="${e(s.key)}"` : `data-music-list="${e(s.id)}"`}>${s.cover ? img(s.cover) : trackImage(s.track)}<strong>${e(s.name)}</strong></button>`).join('')}</div>`
            + (ui.filter !== 'playlists' ? `${recent.length ? `<h2 class="sp-section-title">继续收听</h2><div class="sp-shelf">${recent.slice(0, 12).map(coverCard).join('')}</div>` : ''}<h2 class="sp-section-title">热播歌曲</h2>${homeLoading ? '<div class="music-loading" role="status">正在加载歌曲…</div>' : popular.length ? `<div class="sp-shelf">${popular.slice(0, 15).map(coverCard).join('')}</div>` : empty(homeError || '从搜索或导入开始，找到想听的音乐', homeError ? 'reload-home' : 'search', homeError ? '重新加载' : '搜索音乐')}` : '')
            + `<h2 class="sp-section-title">我的歌单</h2>${d.playlists.length ? `<div class="sp-shelf">${d.playlists.map(p => `<button type="button" class="sp-album" data-music-list="${e(p.id)}">${p.cover ? img(p.cover, '', p.name) : trackImage(L.find(p.keys[0]), '', p.name)}<strong>${e(p.name)}</strong><small>${p.keys.length} 首歌曲</small></button>`).join('')}</div>` : empty('把喜欢的歌放进自己的歌单', 'create', '创建歌单')}`;
    }
    const sourceName = source => platforms[source] || source;
    const searchSources = () => ui.searchMode === 'songs' ? db.musicSettings.sources : ['netease'];
    const searchTracks = () => [...searchGroups.values()].flatMap(group => group.tracks);
    const catalogLabels = { artists: '歌手', albums: '专辑', playlists: '歌单' };
    const catalogMode = () => Object.hasOwn(catalogLabels, ui.searchMode) ? ui.searchMode : '';
    const collectionByline = item => [item.byline, item.count != null ? `${item.count} 首歌曲` : '', sourceName('netease')].filter(Boolean).join(' · ');
    function catalogRow(kind, item, action = 'catalog-result') {
        const artist = kind === 'artists';
        const subtitle = artist ? item.aliases?.join(' / ') || sourceName('netease') : collectionByline(item);
        return `<button type="button" class="music-catalog-row${artist ? ' music-artist-row' : ''}" data-music-action="${action}" data-catalog-id="${e(item.id)}">${img(item.cover)}<span><strong>${e(item.name)}</strong><small>${e(subtitle)}</small></span></button>`;
    }
    function searchGroupContent(group) {
        const action = (label, classes) => `<button type="button" class="${classes}" data-music-action="search-more" data-source="${e(group.source)}">${label}</button>`;
        const rows = group.catalog ? group.entries.map(item => catalogRow(group.catalog, item)).join('') : group.tracks.map(t => row(t, { match: group.matches[t.key] })).join('');
        if (group.loading) return rows + `<div class="music-loading" role="status">${group.page ? '正在加载更多…' : '正在搜索…'}</div>`;
        if (group.error) return rows + `<div class="music-error" role="alert">${e(group.error)} ${action('重试', 'sp-outline')}</div>`;
        if (group.more) return rows + action('加载更多', 'sp-outline music-load-more');
        return rows || empty(group.emptyMessage || `没有找到相关${catalogLabels[group.catalog] || '歌曲'}`);
    }
    function searchResults() {
        if (!searchSources().length) return empty('请在音乐设置中勾选支持搜索的服务');
        if (!searchGroups.size) return empty(ui.query.trim() ? '点击搜索查看所选曲库' : ({ lyrics: '输入记得的一句歌词', artists: '输入歌手名，查找歌手主页', albums: '输入专辑名，也可以加上歌手名', playlists: '按歌单名或场景搜索，例如通勤、跑步' })[ui.searchMode] || '输入歌名、歌手或专辑，开始搜索');
        const count = searchTracks().length;
        return (catalogMode() ? '' : `<div class="music-result-heading" id="music-search-summary" ${count ? '' : 'hidden'}><span>歌曲 · <span id="music-search-count">${count}</span></span><button type="button" data-music-action="play-search">播放全部</button></div>`)
            + [...searchGroups.values()].map(group => `<section aria-label="${e(sourceName(group.source))}"><h2 class="music-result-heading">${e(sourceName(group.source))}</h2><div data-search-group="${e(group.source)}">${searchGroupContent(group)}</div></section>`).join('');
    }
    function sourceSummary() {
        const sources = db.musicSettings.sources;
        if (sources.length === 1) return sourceName(sources[0]);
        return sources.length ? `已选 ${sources.length} 个曲库` : '暂无可搜索曲库';
    }
    function renderSearch() {
        const disabled = searchSources().length ? '' : 'disabled';
        const modes = `<div class="music-search-modes" role="group" aria-label="搜索方式">${[['songs', '歌曲'], ['lyrics', '歌词'], ...Object.entries(catalogLabels)].map(([mode, label]) => `<button type="button" class="sp-pill" data-music-action="search-mode" data-mode="${mode}" aria-pressed="${mode === ui.searchMode}">${label}</button>`).join('')}</div>`;
        const source = ui.searchMode !== 'songs' ? `<span class="sp-source">${sourceName('netease')}</span>` : `<button type="button" id="music-source" class="sp-source" data-music-action="sources" aria-haspopup="dialog" aria-labelledby="music-source-label music-source-value" ${disabled}><span id="music-source-value">${e(sourceSummary())}</span>${icon('down')}</button>`;
        const [placeholder, searchLabel] = ({ lyrics: ['输入一句歌词', '搜索歌词'], artists: ['输入歌手名', '搜索歌手'], albums: ['输入专辑名或专辑名和歌手', '搜索专辑'], playlists: ['输入歌单名或场景', '搜索歌单'] })[ui.searchMode] || ['想播放什么？', '搜索歌曲、歌手或专辑'];
        return titleBar('搜索', ib('settings', 'settings', '音乐服务设置')) + `<form id="music-search-form" class="sp-search">${modes}<label class="sp-searchbox">${icon('search')}<input id="music-query" type="search" value="${e(ui.query)}" placeholder="${placeholder}" aria-label="${searchLabel}" ${catalogMode() ? 'maxlength="120" ' : ''}autocomplete="off"><button type="submit" class="music-search-submit" ${disabled}>搜索</button></label><div class="sp-search-source"><span id="music-source-label">搜索曲库</span>${source}</div></form><div id="music-search-results" aria-live="polite">${searchResults()}</div>`;
    }
    function renderLibrary() {
        const d = L.data();
        return titleBar('音乐库', `${ib('search', 'library-search', '搜索音乐库')}${ib('add', 'create', '创建歌单')}`)
            + `<div class="sp-pills"><button type="button" class="sp-pill active" data-music-action="library">歌单</button><button type="button" class="sp-pill" data-music-list="local">本地歌曲</button><button type="button" class="sp-pill" data-music-action="transfer">导入与导出</button></div><div class="sp-library-sort"><span>${d.playlists.length} 个歌单</span><button type="button" data-music-action="transfer">${icon('download')}导入</button></div><button type="button" class="sp-library-row" data-music-list="liked"><span class="sp-liked-art">${icon('heart')}</span><span><strong>已点赞的歌曲</strong><small>歌单 · ${d.liked.length} 首歌曲</small></span></button><button type="button" class="sp-library-row" data-music-list="recent"><span class="sp-liked-art music-recent-art">${icon('history')}</span><span><strong>最近播放</strong><small>${d.recent.length} 首歌曲</small></span></button>`
            + d.playlists.map(p => `<button type="button" class="sp-library-row" data-music-list="${e(p.id)}">${img(p.cover || L.find(p.keys[0])?.cover)}<span><strong>${e(p.name)}</strong><small>歌单 · ${p.keys.length} 首歌曲</small></span></button>`).join('')
            + `<button type="button" class="sp-library-row" data-music-list="local"><span class="sp-liked-art music-local-art">${icon('folder')}</span><span><strong>本地歌曲</strong><small>${d.tracks.filter(t => t.platform === 'local').length} 首歌曲</small></span></button>`;
    }
    function renderPlaylist() {
        const p = listInfo(), items = tracks(p.keys);
        const spotifySource = p.spotifyId ? externalLink(C.spotifyUrl('playlist', p.spotifyId), '在 Spotify 打开原歌单') : '';
        return `<div class="sp-playlist-top">${ib('back', 'library', '返回音乐库')}${ui.list === 'liked' ? `<div class="sp-playlist-cover sp-liked-art">${icon('heart')}</div>` : (p.cover ? img(p.cover, 'sp-playlist-cover') : trackImage(items[0], 'sp-playlist-cover'))}<h1>${e(p.name)}</h1>${p.description ? `<p class="sp-muted">${e(p.description)}</p>` : ''}<p class="sp-muted">${items.length} 首歌曲</p>${spotifySource}<div class="sp-playlist-controls">${ib('add', ui.list === 'local' ? 'local-import' : 'add-songs', '添加歌曲')}${ib('download', 'export-list', '导出歌单')}${ib('more', 'playlist-menu', '歌单选项')}<button type="button" class="sp-play" data-music-action="play-list" aria-label="播放全部">${icon('play')}</button></div></div><div class="music-list-filter"><input class="sp-field" id="music-list-query" type="search" aria-label="搜索此歌单" placeholder="在歌单中搜索"></div><div id="music-list-tracks">${items.length ? items.map(t => row(t)).join('') : empty('歌单里还没有歌曲', ui.list === 'local' ? 'local-import' : 'search', ui.list === 'local' ? '导入本地歌曲' : '去搜索')}</div>`;
    }
    function renderArtistContent(page) {
        if (page.choices.length) return `<h2 class="sp-section-title">选择歌手</h2>${page.choices.map(artist => catalogRow('artists', artist, 'artist-choice')).join('')}`;
        const artist = page.artist;
        const profile = `<div class="music-artist-profile">${img(artist?.cover)}<div><h1>${e(artist?.name || page.credit.name)}</h1><p class="sp-muted">${sourceName('netease')}</p></div></div>`;
        if (page.loading) return profile + '<div class="music-loading" role="status">正在加载歌手资料…</div>';
        if (page.error) return profile + `<div class="music-error" role="alert">${e(page.error)} <button type="button" class="sp-outline" data-music-action="artist-retry">重试</button></div>`;
        return profile + `<h2 class="sp-section-title">热门歌曲</h2>${page.tracks.map(track => row(track)).join('') || empty('暂无热门歌曲')}`;
    }
    function renderCollectionContent(page) {
        const item = page.entry;
        const play = page.tracks.length ? `<button type="button" class="sp-outline" data-music-action="play-collection">${page.more ? '播放已加载歌曲' : '播放全部'}</button>` : '';
        const summary = `<div class="music-collection-profile">${img(item.cover)}<div><h1>${e(item.name)}</h1><p class="sp-muted">${e(collectionByline(item))}</p></div></div>`
            + (item.description ? `<p class="music-collection-description sp-muted">${e(item.description)}</p>` : '');
        const list = page.tracks.length || page.page ? `<div class="music-collection-heading"><h2>曲目</h2>${play}</div>${page.tracks.map(track => row(track)).join('')}` : '';
        if (page.loading) return summary + list + `<div class="music-loading" role="status">${page.page ? '正在加载更多曲目…' : '正在加载曲目…'}</div>`;
        if (page.error) return summary + list + `<div class="music-error" role="alert">${e(page.error)} <button type="button" class="sp-outline" data-music-action="collection-more">重试</button></div>`;
        if (page.more) return summary + list + '<button type="button" class="sp-outline music-load-more" data-music-action="collection-more">加载更多曲目</button>';
        return summary + (page.tracks.length ? list : empty('暂无可播放曲目'));
    }
    function detailContent(page) {
        return page.kind === 'artists' ? renderArtistContent(page) : renderCollectionContent(page);
    }
    function renderDetail() {
        const id = detailPage.kind === 'artists' ? 'music-artist-content' : 'music-collection-content';
        return `<header class="sp-header">${ib('back', 'detail-back', '返回上一页')}</header><div id="${id}" data-music-detail aria-live="polite">${detailContent(detailPage)}</div>`;
    }
    function render() {
        if (!root) return;
        root.dataset.theme = db.musicSettings.theme;
        $('#music-content').innerHTML = ({ home: renderHome, search: renderSearch, library: renderLibrary, playlist: renderPlaylist, detail: renderDetail })[ui.page]();
        let tab = ui.page;
        for (let page = detailPage; tab === 'detail' && page; page = page.parent) tab = page.previous.page;
        root.querySelectorAll('[data-music-page]').forEach(b => { const active = b.dataset.musicPage === tab || tab === 'playlist' && b.dataset.musicPage === 'library'; if (active) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
        mini(); renderPlayer();
    }
    const statusText = () => ({ idle: '', loading: '正在获取播放地址…', buffering: '缓冲中…', playing: '', paused: '已暂停', error: '播放失败' })[player.state.status];
    function placeFloating(element, position) {
        if (!position || element.hidden) return;
        const viewport = window.visualViewport;
        const left = viewport?.offsetLeft || 0, top = viewport?.offsetTop || 0;
        const width = viewport?.width ?? document.documentElement.clientWidth;
        const height = viewport?.height ?? document.documentElement.clientHeight;
        const x = Math.max(left, Math.min(position.x, left + width - element.offsetWidth));
        const y = Math.max(top, Math.min(position.y, top + height - element.offsetHeight));
        element.style.setProperty('--music-float-x', `${x}px`);
        element.style.setProperty('--music-float-y', `${y}px`);
        element.classList.add('music-floating-positioned');
    }
    function placeFloatingPlayer() {
        placeFloating(floating, floatingPosition);
        if (floating.hidden || floating.dataset.style !== 'cd' || floatingControls.hidden) return;
        const viewport = window.visualViewport;
        const { left, top, width, height } = floating.getBoundingClientRect();
        const centerX = left + width / 2, centerY = top + height / 2;
        const viewportTop = viewport?.offsetTop ?? 0;
        const viewportBottom = viewportTop + (viewport?.height ?? document.documentElement.clientHeight);
        const viewportMiddle = (viewport?.offsetLeft ?? 0) + (viewport?.width ?? document.documentElement.clientWidth) / 2;
        floatingControls.dataset.side = centerX < viewportMiddle ? 'right' : 'left';
        // A centered arc reaches about 82px above and below the disc center.
        const above = centerY - viewportTop, below = viewportBottom - centerY;
        floatingControls.dataset.tilt = Math.min(above, below) >= 84 ? 'center' : above < below ? 'down' : 'up';
    }
    function setFloatingControlsOpen(open, restoreFocus = false) {
        if (floating.dataset.style !== 'cd' || floatingControls.hidden === !open) return;
        floatingControls.hidden = !open;
        floatingHandle.setAttribute('aria-expanded', String(open));
        if (open) {
            placeFloatingPlayer();
            if (window.CloseWatcher) {
                floatingCloseWatcher = new CloseWatcher();
                floatingCloseWatcher.addEventListener('close', () => setFloatingControlsOpen(false, true));
            }
        } else {
            floatingCloseWatcher?.destroy();
            floatingCloseWatcher = null;
            if (restoreFocus && getComputedStyle(floatingHandle).visibility === 'visible' && !floating.hidden) {
                floatingHandle.focus({ preventScroll: true });
            }
        }
    }
    function enableFloatingDrag() {
        let drag, suppressClick = false;
        floating.addEventListener('pointerdown', event => {
            if (drag || !event.isPrimary || event.button !== 0) return;
            suppressClick = false;
            if (!floatingHandle.contains(event.target)) return;
            const { left, top } = floating.getBoundingClientRect();
            drag = { id: event.pointerId, startX: event.clientX, startY: event.clientY, left, top, moved: false };
        });
        window.addEventListener('pointermove', event => {
            if (event.pointerId !== drag?.id) return;
            if (!event.buttons || floating.hidden) {
                finish(event);
                return;
            }
            const dx = event.clientX - drag.startX, dy = event.clientY - drag.startY;
            if (!drag.moved) {
                if (Math.hypot(dx, dy) < 6) return;
                drag.moved = true;
                suppressClick = true;
                setFloatingControlsOpen(false);
                floating.setPointerCapture(event.pointerId);
                floating.classList.add('music-floating-dragging');
            }
            floatingPosition = { x: drag.left + dx, y: drag.top + dy };
            placeFloatingPlayer();
        });
        function finish(event) {
            if (event.pointerId !== drag?.id) return;
            if (drag.moved && !floating.hidden) {
                const { left, top } = floating.getBoundingClientRect();
                floatingPosition = { x: left, y: top };
            }
            drag = null;
            floating.classList.remove('music-floating-dragging');
        }
        window.addEventListener('pointerup', finish);
        window.addEventListener('pointercancel', finish);
        floating.addEventListener('lostpointercapture', event => {
            if (event.target === floating) finish(event);
        });
        floating.addEventListener('click', event => {
            if (!suppressClick || !event.detail) return;
            suppressClick = false;
            event.stopImmediatePropagation();
            event.preventDefault();
        }, true);
        window.addEventListener('resize', placeFloatingPlayer);
        window.visualViewport?.addEventListener('resize', placeFloatingPlayer);
        window.visualViewport?.addEventListener('scroll', placeFloatingPlayer);
    }
    function lyricPreferences() {
        const { enabled, font, size, color, position, transparent, twoLines, secondLine, karaoke, karaokeColor, showClose } = db.musicSettings.lyrics || {};
        const validColor = value => typeof value === 'string' && /^#[\da-f]{6}$/i.test(value);
        return {
            enabled: enabled === true,
            font: Object.hasOwn(lyricFonts, font) || (font === 'custom' && db.musicSettings.lyricFont) ? font : 'default',
            size: validLyricSize(size) ? size : lyricSize.default,
            color: validColor(color) ? color : '',
            position: Number.isFinite(position?.x) && Number.isFinite(position?.y) ? position : null,
            transparent: transparent === true,
            twoLines: twoLines === true,
            secondLine: Object.hasOwn(lyricSecondLineOptions, secondLine) ? secondLine : 'next',
            karaoke: karaoke === true,
            karaokeColor: validColor(karaokeColor) ? karaokeColor : defaultKaraokeColor,
            showClose: showClose !== false
        };
    }
    function applyLyricSize(size) {
        const value = `${size}px`;
        floatingLyrics.style.setProperty('--music-floating-lyric-size', value);
        $('.music-lyric-preview')?.style.setProperty('--music-floating-lyric-size', value);
        floatingLyricSizeHandle.setAttribute('aria-valuenow', String(size));
    }
    function applyLyricAppearance(preferences) {
        const family = preferences.font === 'custom' && importedLyricFont
            ? `"${lyricFontFamily}", Arial, "Microsoft YaHei", sans-serif`
            : lyricFonts[preferences.font]?.family || '';
        for (const element of [root, floatingLyrics]) {
            element.style.setProperty('--music-lyrics-font', family);
            element.style.setProperty('--music-lyrics-color', preferences.color);
            element.style.setProperty('--music-lyric-sung-color', preferences.karaokeColor);
        }
        applyLyricSize(preferences.size);
        floatingLyrics.classList.toggle('music-lyrics-transparent', preferences.transparent);
        floatingLyrics.querySelector('[data-music-action="hide-lyrics"]').hidden = !preferences.showClose;
        const preview = $('.music-lyric-preview');
        if (preview) {
            preview.classList.toggle('music-lyrics-transparent', preferences.transparent);
            preview.classList.toggle('music-lyrics-karaoke', preferences.karaoke);
            const secondLine = preview.querySelector('.music-lyric-next');
            secondLine.hidden = !preferences.twoLines;
            secondLine.textContent = lyricSecondLineOptions[preferences.secondLine];
            $('#music-lyric-second-line-options').hidden = !preferences.twoLines;
            $('#music-karaoke-color-row').hidden = !preferences.karaoke;
        }
        const toggle = $('[data-music-action="floating-lyrics"]');
        toggle?.setAttribute('aria-pressed', String(preferences.enabled));
    }
    function saveLyricPreferences(changes) {
        const preferences = db.musicSettings.lyrics = { ...lyricPreferences(), ...changes };
        applyLyricAppearance(preferences);
        progress();
        placeFloating(floatingLyrics, preferences.position);
        return L.save(['musicSettings']);
    }
    function saveLyricSize(size) {
        if (size !== lyricPreferences().size) void saveLyricPreferences({ size }).catch(handleError);
    }
    async function loadLyricFont(font) {
        if (typeof font?.name !== 'string' || !font.name || typeof font.source !== 'string'
            || !/^data:application\/octet-stream;base64,[a-z\d+/]+={0,2}$/i.test(font.source)) {
            throw new Error('无法读取字体文件');
        }
        return new FontFace(lyricFontFamily, `url(${font.source})`).load();
    }
    function useLyricFont(name, face) {
        document.fonts.add(face);
        if (importedLyricFont) document.fonts.delete(importedLyricFont.face);
        importedLyricFont = { name, face };
        applyLyricAppearance(lyricPreferences());
    }
    function savedLyricFontName(font) {
        return typeof font.name === 'string' && font.name.trim() ? font.name : '已导入字体';
    }
    function updateLyricFontOptions() {
        const field = $('#music-lyric-font');
        if (!field) return;
        const options = Object.entries(lyricFonts).map(([value, { label }]) => `<option value="${value}">${label}</option>`);
        if (importedLyricFont) options.push(`<option value="custom">${e(importedLyricFont.name)}</option>`);
        options.push('<option value="import">导入字体…</option>');
        field.innerHTML = options.join('');
        const font = lyricPreferences().font;
        field.value = font === 'custom' && !importedLyricFont ? 'default' : font;
        field.disabled = changingLyricFont;
        const row = $('#music-lyric-imported-font');
        const saved = db.musicSettings.lyricFont;
        row.hidden = !saved;
        row.querySelector('span').textContent = saved ? savedLyricFontName(saved) : '';
        row.querySelector('button').disabled = changingLyricFont;
    }
    function showLyricFontError(message) {
        const status = $('#music-lyric-font-error');
        if (!status) {
            if (message) toast(message);
            return;
        }
        status.textContent = message;
        status.hidden = !message;
    }
    async function importLyricFont(file) {
        if (changingLyricFont || lyricFontDialog) return;
        changingLyricFont = true;
        updateLyricFontOptions();
        try {
            if (!lyricFontFormats.some(extension => file.name.toLowerCase().endsWith(extension))) {
                showLyricFontError('请选择 .ttf、.otf、.woff 或 .woff2 字体文件');
                return;
            }
            const source = await new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(reader.result);
                reader.onerror = () => reject(reader.error);
                reader.readAsDataURL(new Blob([file], { type: 'application/octet-stream' }));
            });
            const font = { name: file.name, source };
            const face = await loadLyricFont(font);
            const settings = db.musicSettings;
            const previousFont = settings.lyricFont;
            const previousChoice = lyricPreferences().font;
            settings.lyricFont = font;
            settings.lyrics = { ...lyricPreferences(), font: 'custom' };
            try {
                await L.save(['musicSettings']);
            } catch {
                if (previousFont) settings.lyricFont = previousFont;
                else delete settings.lyricFont;
                if (settings.lyrics.font === 'custom') settings.lyrics.font = previousChoice;
                applyLyricAppearance(lyricPreferences());
                showLyricFontError('字体保存失败，请检查设备存储空间');
                return;
            }
            useLyricFont(font.name, face);
            toast('歌词字体已导入');
        } catch {
            showLyricFontError('无法打开这个字体文件，请换一个字体文件再试');
        } finally {
            changingLyricFont = false;
            updateLyricFontOptions();
        }
    }
    function confirmLyricFontRemoval(trigger, name) {
        const dialog = document.createElement('dialog');
        dialog.id = 'music-lyric-font-confirm';
        dialog.setAttribute('aria-labelledby', 'music-lyric-font-confirm-title');
        dialog.setAttribute('aria-describedby', 'music-lyric-font-confirm-description');
        const fallback = lyricPreferences().font === 'custom' ? '歌词会改用默认字体。' : '';
        dialog.innerHTML = `<section>
            <h2 id="music-lyric-font-confirm-title">删除已导入字体？</h2>
            <p id="music-lyric-font-confirm-description">从本机的歌词设置中删除「${e(name)}」。${fallback}设备上的原文件会保留。</p>
            <footer><button type="button" autofocus>取消</button><button type="button" value="delete">删除</button></footer>
        </section>`;
        lyricFontDialog = dialog;
        root.append(dialog);
        return new Promise(resolve => {
            const historyKey = Date.now();
            let backdropDown = false, pushed = false;
            dialog.addEventListener('pointerdown', event => { backdropDown = event.target === dialog; });
            dialog.addEventListener('click', event => {
                event.stopPropagation();
                if (event.target.matches('button')) dialog.close(event.target.value);
                else if (backdropDown && event.target === dialog) dialog.close();
                backdropDown = false;
            });
            function finish() {
                window.removeEventListener('popstate', onBack, true);
                lyricFontDialog = null;
                dialog.remove();
                if (trigger.isConnected) trigger.focus({ preventScroll: true });
                resolve(dialog.returnValue === 'delete');
            }
            function onBack(event) {
                if (event.state?.ovoMusicFontDelete === historyKey) return;
                event.stopImmediatePropagation();
                pushed = false;
                if (dialog.open) dialog.close();
                else finish();
            }
            dialog.showModal();
            try {
                history.pushState({ ...history.state, ovoMusicFontDelete: historyKey }, '');
                pushed = true;
                window.addEventListener('popstate', onBack, true);
            } catch { /* 浏览器不允许写历史记录时，仍可直接关闭原生弹窗。 */ }
            dialog.addEventListener('close', () => {
                if (pushed && history.state?.ovoMusicFontDelete === historyKey) history.back();
                else finish();
            }, { once: true });
        });
    }
    async function deleteLyricFont(trigger) {
        const font = db.musicSettings.lyricFont;
        if (!font || changingLyricFont || lyricFontDialog) return;
        if (!await confirmLyricFontRemoval(trigger, savedLyricFontName(font))) return;
        const settings = db.musicSettings;
        if (!trigger.isConnected || settings.lyricFont !== font) return;
        changingLyricFont = true;
        updateLyricFontOptions();
        showLyricFontError('');
        const wasSelected = settings.lyrics?.font === 'custom';
        delete settings.lyricFont;
        if (wasSelected) settings.lyrics.font = 'default';
        let deleted = false;
        try {
            await L.save(['musicSettings']);
            deleted = true;
        } catch {
            db.musicSettings.lyricFont = font;
            if (wasSelected) db.musicSettings.lyrics.font = 'custom';
            showLyricFontError('删除失败，已保留原字体，请重试');
        }
        changingLyricFont = false;
        if (deleted) {
            if (importedLyricFont) document.fonts.delete(importedLyricFont.face);
            importedLyricFont = null;
            applyLyricAppearance(lyricPreferences());
            toast('已删除导入的歌词字体');
        }
        updateLyricFontOptions();
        if (trigger.isConnected) (deleted ? $('#music-lyric-font') : trigger).focus({ preventScroll: true });
    }
    function watchLyricFontPicker() {
        const field = $('#music-lyric-font');
        const sheet = $('#music-sheet');
        const openPicker = () => document.querySelector('.centered-select-overlay:not([hidden])');
        function pauseSheet() {
            const picker = openPicker();
            if (!picker || sheet.inert) return;
            sheet.inert = true;
            const observer = new MutationObserver(() => {
                if (!picker.hidden) return;
                observer.disconnect();
                syncModalInert();
            });
            observer.observe(picker, { attributes: true, attributeFilter: ['hidden'] });
        }
        field.addEventListener('click', pauseSheet);
        field.addEventListener('keydown', pauseSheet);
        watchPickerClose(() => {
            const closeButton = openPicker()?.querySelector('.centered-select-close');
            if (closeButton) closeButton.click();
            else dismiss();
        });
    }
    function enableFloatingLyricResize(handle) {
        const clamp = size => Math.max(lyricSize.min, Math.min(lyricSize.max, size));
        let resize;
        handle.addEventListener('pointerdown', event => {
            if (resize || !event.isPrimary || event.button !== 0) return;
            const { size, position } = lyricPreferences();
            resize = { id: event.pointerId, x: event.clientX, y: event.clientY, startSize: size, size, position };
            handle.setPointerCapture(event.pointerId);
        });
        handle.addEventListener('pointermove', event => {
            if (event.pointerId !== resize?.id || floatingLyrics.hidden) return;
            const distance = event.clientX - resize.x + resize.y - event.clientY;
            const size = clamp(resize.startSize + Math.round(distance / 3));
            if (size === resize.size) return;
            resize.size = size;
            applyLyricSize(size);
            placeFloating(floatingLyrics, resize.position);
        });
        function finishResize(event) {
            if (event.pointerId !== resize?.id) return;
            const { size, position } = resize;
            resize = null;
            if (event.type === 'pointerup') saveLyricSize(size);
            else {
                applyLyricSize(lyricPreferences().size);
                placeFloating(floatingLyrics, position);
            }
        }
        for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
            handle.addEventListener(event, finishResize);
        }
        handle.addEventListener('keydown', event => {
            const { size } = lyricPreferences();
            const sizes = {
                ArrowUp: size + 1, ArrowRight: size + 1, ArrowDown: size - 1, ArrowLeft: size - 1,
                Home: lyricSize.min, End: lyricSize.max
            };
            if (!Object.hasOwn(sizes, event.key)) return;
            event.preventDefault();
            saveLyricSize(clamp(sizes[event.key]));
        });
    }
    function initFloatingLyrics() {
        floatingLyrics = document.createElement('aside');
        floatingLyrics.id = 'music-floating-lyrics';
        floatingLyrics.className = 'music-floating-lyrics';
        floatingLyrics.hidden = true;
        floatingLyrics.setAttribute('aria-label', '悬浮歌词');
        floatingLyrics.innerHTML = `<div class="music-floating-lyric-lines"><p class="music-lyric-current" dir="auto"></p><p class="music-lyric-next" dir="auto" hidden></p></div>
            <div class="music-floating-lyric-controls">${ib('close', 'hide-lyrics', '关闭悬浮歌词')}
                <div class="music-floating-lyric-resize" tabindex="0" role="slider" aria-label="悬浮歌词字号"
                    aria-valuemin="${lyricSize.min}" aria-valuemax="${lyricSize.max}" title="向上或向右拖动放大字号">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
                        <path d="m12 20 8-8m-3 8 3-3"/>
                    </svg>
                </div>
            </div>`;
        const dragHandle = floatingLyrics.querySelector('.music-floating-lyric-lines');
        floatingLyricSizeHandle = floatingLyrics.querySelector('.music-floating-lyric-resize');
        floatingLyricLine = dragHandle.querySelector('.music-lyric-current');
        floatingLyricSecondLine = dragHandle.querySelector('.music-lyric-next');
        document.body.append(floatingLyrics);
        floatingLyrics.addEventListener('click', click);
        enableFloatingLyricResize(floatingLyricSizeHandle);
        let drag;
        dragHandle.addEventListener('pointerdown', event => {
            if (drag || !event.isPrimary || event.button !== 0) return;
            const { left, top } = floatingLyrics.getBoundingClientRect();
            drag = { id: event.pointerId, offsetX: event.clientX - left, offsetY: event.clientY - top, moved: false };
            dragHandle.setPointerCapture(event.pointerId);
        });
        dragHandle.addEventListener('pointermove', event => {
            if (event.pointerId !== drag?.id || floatingLyrics.hidden) return;
            drag.moved = true;
            floatingLyrics.classList.add('music-floating-dragging');
            placeFloating(floatingLyrics, { x: event.clientX - drag.offsetX, y: event.clientY - drag.offsetY });
        });
        function finishDrag(event) {
            if (event.pointerId !== drag?.id) return;
            const moved = drag.moved && !floatingLyrics.hidden;
            drag = null;
            floatingLyrics.classList.remove('music-floating-dragging');
            if (moved) {
                const { left: x, top: y } = floatingLyrics.getBoundingClientRect();
                void saveLyricPreferences({ position: { x, y } }).catch(handleError);
            }
        }
        for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
            dragHandle.addEventListener(event, finishDrag);
        }
        const reposition = () => placeFloating(floatingLyrics, lyricPreferences().position);
        window.addEventListener('resize', reposition);
        window.visualViewport?.addEventListener('resize', reposition);
        window.visualViewport?.addEventListener('scroll', reposition);
        applyLyricAppearance(lyricPreferences());
    }
    function lyricIndexAt(lines, time) {
        let low = 0, high = lines.length;
        while (low < high) {
            const mid = Math.floor((low + high) / 2);
            if (lines[mid].time <= time) low = mid + 1;
            else high = mid;
        }
        return low - 1;
    }
    function closestLyricLine(lines, time, text) {
        let distance = 0.3;
        let match;
        for (let index = lyricIndexAt(lines, time + distance); index >= 0; index--) {
            const line = lines[index];
            if (line.time <= time - distance) break;
            const difference = Math.abs(line.time - time);
            if (line.text && difference < distance && (text === undefined || line.text.trim() === text)) {
                match = line;
                distance = difference;
            }
        }
        return match;
    }
    function floatingTranslation(line, lines) {
        const { lyric, translation } = player.state;
        if (floatingLyricTranslations?.lyric !== lyric || floatingLyricTranslations.translation !== translation) {
            const byLine = new Map();
            for (const row of translation) {
                if (!row.text) continue;
                const original = closestLyricLine(lyric, row.time);
                if (!original) continue;
                const matched = byLine.get(original);
                if (!matched || Math.abs(row.time - original.time) < Math.abs(matched.time - original.time)) byLine.set(original, row);
            }
            floatingLyricTranslations = { lyric, translation, byLine };
        }
        let original = line;
        if (lines !== lyric) {
            const exact = lyric[lyricIndexAt(lyric, line.time)];
            original = closestLyricLine(lyric, line.time, line.text.trim()) ?? (exact?.time === line.time ? exact : undefined);
        }
        return original?.translation || floatingLyricTranslations.byLine.get(original)?.text || '';
    }
    function karaokeRuns(line, end) {
        if (line.words && line.words.map(word => word.text).join('') === line.text) {
            return line.words.map((word, index) => ({ ...word, end: word.end ?? line.words[index + 1]?.time ?? end }));
        }
        const parts = line.text.match(/\p{Script=Han}|[^\s\p{Script=Han}]+|\s+/gu) || [line.text];
        const step = (end - line.time) / line.text.length;
        let time = line.time;
        return parts.map(text => {
            const segment = { text, time, end: time + step * text.length };
            time = segment.end;
            return segment;
        });
    }
    function renderFloatingLyric(line, secondText, end, preferences) {
        const current = floatingLyricContent;
        if (current?.line !== line || current.end !== end || current.karaoke !== preferences.karaoke) {
            const runs = preferences.karaoke ? karaokeRuns(line, end) : [];
            const words = document.createDocumentFragment();
            for (const run of runs) {
                run.element = document.createElement('span');
                run.element.className = 'music-lyric-word';
                run.element.textContent = run.text;
                words.append(run.element);
            }
            floatingLyricLine.replaceChildren(runs.length ? words : line.text);
            floatingLyricContent = { line, end, karaoke: preferences.karaoke, runs };
        }
        const resize = floatingLyrics.hidden || floatingLyricContent !== current || floatingLyricSecondLine.textContent !== secondText;
        if (floatingLyricSecondLine.textContent !== secondText) floatingLyricSecondLine.textContent = secondText;
        floatingLyricSecondLine.hidden = !secondText;
        floatingLyrics.hidden = false;
        if (resize && !floatingLyrics.classList.contains('music-floating-dragging')) placeFloating(floatingLyrics, preferences.position);
    }
    function updateFloatingLyrics(preferences = lyricPreferences()) {
        const audio = player.audio;
        const { status, lyric, wordLyrics, lyricOffset } = player.state;
        const canFloat = preferences.enabled && player.current() && audio?.src && !audio.ended
            && ['playing', 'buffering', 'paused'].includes(status);
        const lines = preferences.karaoke && wordLyrics.length ? wordLyrics : lyric;
        const time = (audio?.currentTime || 0) + lyricOffset;
        const index = canFloat ? lyricIndexAt(lines, time) : -1;
        const line = lines[index];
        if (line?.text) {
            const next = lines[index + 1];
            const estimatedEnd = line.time + Math.min(8, Math.max(2, line.text.length / 7));
            const audioEnd = audio.duration + lyricOffset;
            const end = next?.time ?? (audioEnd > line.time ? Math.min(estimatedEnd, audioEnd) : estimatedEnd);
            let secondText = '';
            if (preferences.twoLines) {
                secondText = preferences.secondLine === 'translation' ? floatingTranslation(line, lines) : next?.text || '';
            }
            renderFloatingLyric(line, secondText, end, preferences);
            for (const word of floatingLyricContent.runs) {
                const fraction = word.end > word.time
                    ? Math.max(0, Math.min(1, (time - word.time) / (word.end - word.time))) : Number(time >= word.time);
                const fill = `${(fraction * 100).toFixed(2)}%`;
                if (word.fill === fill) continue;
                word.fill = fill;
                word.element.style.setProperty('--music-lyric-fill', fill);
            }
        } else {
            floatingLyrics.hidden = true;
        }
        if (canFloat && lines.length && preferences.karaoke && status === 'playing' && !audio.paused) {
            if (!floatingLyricFrame) floatingLyricFrame = requestAnimationFrame(() => {
                floatingLyricFrame = 0;
                updateFloatingLyrics();
            });
        } else if (floatingLyricFrame) {
            cancelAnimationFrame(floatingLyricFrame);
            floatingLyricFrame = 0;
        }
    }
    function mini() {
        const t = player.current(), { status } = player.state;
        const busy = ['loading', 'buffering'].includes(status), playing = ['playing', 'buffering'].includes(status);
        $('#music-mini').hidden = !t;
        if (t) $('#music-mini').innerHTML = `<button type="button" class="sp-mini-song" data-music-action="player" aria-label="展开播放器">${trackImage(t)}<span><strong>${e(t.name)}</strong><small>${e(ui.together ? '和' + (character()?.realName || character()?.name || '角色') + '一起听' : statusText() || t.artist)}</small></span></button>${ib('together', 'together', '邀请角色一起听')}${ib(playing ? 'pause' : 'play', 'play', playing ? '暂停' : '播放')}${busy ? '<span class="music-spinner" aria-label="加载中"></span>' : ''}<div class="sp-mini-progress"><span id="music-mini-progress"></span></div>`;
        if (floating) {
            floating.dataset.theme = db.musicSettings.theme;
            const style = db.musicSettings.floatingPlayerStyle;
            if (floating.dataset.style !== style) {
                setFloatingControlsOpen(false);
                floating.dataset.style = style;
                floatingHandle.setAttribute('aria-label', style === 'cd' ? '唱片播放控制' : '返回音乐');
                if (style === 'cd') {
                    floatingHandle.setAttribute('aria-controls', floatingControls.id);
                    floatingHandle.setAttribute('aria-expanded', 'false');
                } else {
                    floatingHandle.removeAttribute('aria-controls');
                    floatingHandle.removeAttribute('aria-expanded');
                }
                floatingControls.hidden = style === 'cd';
            }
            floating.dataset.spinning = String(status === 'playing');
            floating.hidden = floatingDismissed || !t || root.classList.contains('active') || !['playing', 'paused', 'buffering', 'loading'].includes(status);
            if (floating.hidden) setFloatingControlsOpen(false);
            if (t) {
                const markup = `<span class="music-floating-disc">${trackImage(t)}</span><span class="music-floating-title">${e(t.name)}</span>`;
                if (markup !== floatingSongMarkup) {
                    floatingSongMarkup = markup;
                    floatingHandle.innerHTML = markup;
                    floatingHandle.setAttribute('aria-description', t.name);
                }
                const play = floating.querySelector('[data-music-action="play"]');
                const label = playing ? '暂停' : '播放';
                if (play.getAttribute('aria-label') !== label) {
                    play.setAttribute('aria-label', label);
                    play.innerHTML = icon(playing ? 'pause' : 'play');
                }
            }
            placeFloatingPlayer();
        }
        progress();
    }
    const artistCreditAttempts = new Map();
    function playerCredits(track) {
        return track.artists?.length ? track.artists : track.artist.split(/\s+\/\s+/).map(name => ({ name }));
    }
    function artistByline(track) {
        if (!P.canLoadArtwork(track) || track.artist === '未知歌手' && !track.artists?.length) return `<p>${e(track.artist)}</p>`;
        return `<div class="music-artist-byline">${playerCredits(track).map(credit => `<button type="button" data-music-action="artist-credit" data-credit-name="${e(credit.name)}" data-artist-id="${e(credit.id)}" aria-label="查看歌手：${e(credit.name)}">${e(credit.name)}</button>`).join('<span aria-hidden="true">/</span>')}</div>`;
    }
    async function loadArtistCredits(track, signal) {
        const result = await P.run('artist-credits', track.id, 'netease', { signal });
        const credits = result.tracks.find(song => song.key === track.key)?.artists;
        const stored = L.find(track.key);
        if (stored && credits?.some(credit => P.isNeteaseId(credit.id))) stored.artists = credits;
        return credits?.filter(credit => P.isNeteaseId(credit.id)) || [];
    }
    function preparePlayerCredits(track) {
        if (track.artists?.some(credit => P.isNeteaseId(credit.id)) || !P.canLoadArtwork(track) || !track.artist.includes('/')) return;
        if (artistCreditAttempts.get(track.key) > Date.now()) return;
        if (artistCreditAttempts.size >= 100) artistCreditAttempts.delete(artistCreditAttempts.keys().next().value);
        artistCreditAttempts.set(track.key, Date.now() + 180000);
        void loadArtistCredits(track).then(credits => {
            if (!credits.length || player.current()?.key !== track.key || !ui.player || !$('#music-modal').hidden) return;
            const byline = $('.music-artist-byline');
            if (byline?.contains(document.activeElement)) return;
            if (byline) byline.outerHTML = artistByline(L.find(track.key) || track);
        }).catch(() => {});
    }
    function renderLyrics() {
        const { lyric, lyricText, translation } = player.state;
        const originalTimes = new Set(lyric.map(line => line.time));
        const rows = lyric.length ? lyric.map((line, index) => {
            let translated = '';
            if (ui.translating) {
                translated = line.translation || (translation.find(row => row.time === line.time)
                    ?? translation.find(row => !originalTimes.has(row.time) && Math.abs(row.time - line.time) < 0.3))?.text;
            }
            return `<button type="button" data-lyric-index="${index}">${e(line.text)}${translated ? `<small>${e(translated)}</small>` : ''}</button>`;
        }).join('') : `<p>${e(lyricText || '暂未获取到歌词')}</p>`;
        return `<div class="music-lyrics" id="music-lyrics" aria-label="歌词">${rows}</div>`;
    }
    function openLyricStyle(trigger) {
        const preferences = lyricPreferences();
        const { size, color, transparent, twoLines, secondLine, karaoke, showClose } = preferences;
        const themeColor = db.musicSettings.theme === 'dark' ? '#e6edf1' : '#171717';
        const switchRow = (id, label, checked, controls = '') => `<label class="music-lyric-row music-lyric-switch">
            <span>${label}</span><input type="checkbox" role="switch" id="${id}"${checked ? ' checked' : ''}${controls ? ` aria-controls="${controls}"` : ''}>
            <span class="music-lyric-switch-track" aria-hidden="true"></span></label>`;
        modal('歌词样式', `<div class="music-lyric-appearance">
            <div class="music-lyric-group">
                <div class="music-lyric-row"><label for="music-lyric-font">字体</label><select id="music-lyric-font" class="sp-field"></select></div>
                <div class="music-lyric-row" id="music-lyric-imported-font" hidden>
                    <span></span><button type="button" data-music-action="delete-lyric-font" aria-haspopup="dialog">删除已导入字体</button>
                </div>
                <input type="file" id="music-lyric-font-file" accept="${lyricFontFormats.join(',')}" hidden>
                <p id="music-lyric-font-error" class="music-error" role="alert" hidden></p>
                <div class="music-lyric-row music-lyric-size">
                    <div class="music-lyric-size-heading">
                        <label for="music-lyric-size-range">悬浮歌词字号</label>
                        <button type="button" id="music-lyric-size-reset">恢复默认字号</button>
                    </div>
                    <div class="music-lyric-size-fields">
                        <input type="range" id="music-lyric-size-range" min="${lyricSize.min}" max="${lyricSize.max}" step="1" value="${size}">
                        <input type="text" id="music-lyric-size-number" inputmode="numeric" value="${size}" aria-label="输入悬浮歌词字号" aria-describedby="music-lyric-size-error">
                    </div>
                    <p id="music-lyric-size-error" class="music-lyric-size-error" aria-live="polite"></p>
                </div>
                <div class="music-lyric-row"><label for="music-lyric-color">文字颜色</label><div class="music-lyric-color-controls">
                    <input type="color" id="music-lyric-color" value="${color || themeColor}">
                    <button type="button" class="music-lyric-theme-color" data-music-action="reset-lyric-color" data-color="${themeColor}">跟随主题</button>
                </div></div>
            </div>
            <div class="music-lyric-group">
                ${switchRow('music-lyric-transparent', '透明背景', transparent)}
                ${switchRow('music-lyric-two-lines', '双行歌词', twoLines, 'music-lyric-second-line-options')}
                <div id="music-lyric-second-line-options" role="group" aria-label="第二行显示"${twoLines ? '' : ' hidden'}>
                    ${Object.entries(lyricSecondLineOptions).map(([value, label]) => `<label class="music-lyric-row">
                        <span>${label}</span><input class="sp-radio" type="radio" name="music-lyric-second-line" value="${value}"${secondLine === value ? ' checked' : ''}>
                    </label>`).join('')}
                </div>
                ${switchRow('music-lyric-show-close', '显示关闭按钮', showClose)}
                ${switchRow('music-lyric-karaoke', '跟唱变色', karaoke, 'music-karaoke-color-row')}
                <div class="music-lyric-row" id="music-karaoke-color-row"${karaoke ? '' : ' hidden'}>
                    <span id="music-karaoke-color-label">跟唱颜色</span>
                    <button type="button" class="music-lyric-color-swatch" data-music-action="karaoke-color" aria-labelledby="music-karaoke-color-label" aria-haspopup="dialog"><span></span></button>
                </div>
            </div>
            <div class="music-lyric-preview">
                <p><span class="music-lyric-word" style="--music-lyric-fill:50%">歌词预览</span></p>
                <p class="music-lyric-next"${twoLines ? '' : ' hidden'}>${lyricSecondLineOptions[secondLine]}</p>
            </div>
        </div>`, trigger);
        updateLyricFontOptions();
        applyLyricAppearance(preferences);
        watchLyricFontPicker();
        const range = $('#music-lyric-size-range');
        const number = $('#music-lyric-size-number');
        const error = $('#music-lyric-size-error');
        function syncSizeFields(value) {
            range.value = number.value = String(value);
            number.removeAttribute('aria-invalid');
            error.textContent = '';
            applyLyricSize(value);
        }
        range.addEventListener('input', () => syncSizeFields(range.valueAsNumber));
        range.addEventListener('change', () => saveLyricSize(range.valueAsNumber));
        number.addEventListener('input', () => {
            const text = number.value.trim();
            const value = Number(text);
            const valid = /^\d+$/.test(text) && validLyricSize(value);
            if (!valid) {
                number.setAttribute('aria-invalid', 'true');
                error.textContent = `请输入 ${lyricSize.min} 到 ${lyricSize.max} 之间的整数`;
                return;
            }
            number.removeAttribute('aria-invalid');
            error.textContent = '';
            range.value = String(value);
            saveLyricSize(value);
        });
        $('#music-lyric-size-reset').addEventListener('click', () => {
            syncSizeFields(lyricSize.default);
            saveLyricSize(lyricSize.default);
        });
    }
    function colorToHsv(hex) {
        const [red, green, blue] = hex.slice(1).match(/../g).map(pair => parseInt(pair, 16) / 255);
        const value = Math.max(red, green, blue);
        const range = value - Math.min(red, green, blue);
        if (!range) return { hue: 0, saturation: 0, value };
        const sector = value === red ? (green - blue) / range
            : value === green ? 2 + (blue - red) / range : 4 + (red - green) / range;
        return { hue: (sector * 60 + 360) % 360, saturation: range / value, value };
    }
    function hsvToColor({ hue, saturation, value }) {
        const channel = shift => {
            const sector = (shift + hue / 60) % 6;
            const level = value * (1 - saturation * Math.max(0, Math.min(sector, 4 - sector, 1)));
            return Math.round(level * 255).toString(16).padStart(2, '0');
        };
        return `#${channel(5)}${channel(3)}${channel(1)}`;
    }
    function closeKaraokeColorPicker(color) {
        if (!karaokeColorPicker) return;
        const { dialog, trigger } = karaokeColorPicker;
        karaokeColorPicker = null;
        dialog.close();
        dialog.remove();
        if (color) void saveLyricPreferences({ karaokeColor: color }).catch(handleError);
        else applyLyricAppearance(lyricPreferences());
        if (trigger.isConnected) trigger.focus({ preventScroll: true });
    }
    function openKaraokeColorPicker(trigger) {
        if (karaokeColorPicker) return;
        const dialog = document.createElement('dialog');
        dialog.id = 'music-karaoke-picker';
        dialog.setAttribute('aria-labelledby', 'music-karaoke-picker-title');
        dialog.innerHTML = `<form method="dialog">
            <div class="music-karaoke-picker-heading"><h2 id="music-karaoke-picker-title">跟唱颜色</h2>
                <button type="button" aria-label="关闭取色面板" data-karaoke-dismiss>${icon('close')}</button></div>
            <div class="music-karaoke-spectrum" role="group" tabindex="0" aria-label="颜色区域。左右键调浓淡，上下键调明暗"><span aria-hidden="true"></span></div>
            <label class="music-karaoke-field" for="music-karaoke-hue">色调<input type="range" id="music-karaoke-hue" min="0" max="359"></label>
            <label class="music-karaoke-field" for="music-karaoke-hex">颜色值<span class="music-karaoke-color-value">
                <span aria-hidden="true"></span><input type="text" id="music-karaoke-hex" required maxlength="7" pattern="#?[a-fA-F0-9]{6}" placeholder="${defaultKaraokeColor.toUpperCase()}" autocomplete="off" spellcheck="false"></span></label>
            <div class="music-karaoke-picker-actions">
                <button type="button" class="music-karaoke-reset" data-karaoke-reset>恢复默认</button>
                <button type="button" data-karaoke-dismiss>取消</button><button type="submit">确定</button>
            </div>
        </form>`;
        const hex = dialog.querySelector('#music-karaoke-hex');
        const hue = dialog.querySelector('#music-karaoke-hue');
        const spectrum = dialog.querySelector('.music-karaoke-spectrum');
        const clamp = value => Math.max(0, Math.min(1, value));
        let color = lyricPreferences().karaokeColor, hsv = colorToHsv(color), pointerId, backdropDown;
        function paint(updateHex = true) {
            if (updateHex) hex.value = color.toUpperCase();
            hue.value = hsv.hue;
            dialog.style.setProperty('--music-karaoke-draft', color);
            spectrum.style.setProperty('--music-karaoke-hue', hsv.hue);
            spectrum.style.setProperty('--music-karaoke-x', `${hsv.saturation * 100}%`);
            spectrum.style.setProperty('--music-karaoke-y', `${(1 - hsv.value) * 100}%`);
            applyLyricAppearance({ ...lyricPreferences(), karaokeColor: color });
        }
        function selectPoint(event) {
            const { left, top, width, height } = spectrum.getBoundingClientRect();
            hsv.saturation = clamp((event.clientX - left) / width);
            hsv.value = clamp(1 - (event.clientY - top) / height);
            color = hsvToColor(hsv);
            paint();
        }
        spectrum.addEventListener('pointerdown', event => {
            if (!event.isPrimary || event.button !== 0) return;
            pointerId = event.pointerId;
            spectrum.setPointerCapture(pointerId);
            selectPoint(event);
        });
        spectrum.addEventListener('pointermove', event => { if (event.pointerId === pointerId) selectPoint(event); });
        spectrum.addEventListener('lostpointercapture', () => { pointerId = undefined; });
        spectrum.addEventListener('keydown', event => {
            const adjustments = { ArrowLeft: ['saturation', -.02], ArrowRight: ['saturation', .02], ArrowUp: ['value', .02], ArrowDown: ['value', -.02] };
            const adjustment = adjustments[event.key];
            if (!adjustment) return;
            event.preventDefault();
            const [key, step] = adjustment;
            hsv[key] = clamp(hsv[key] + step);
            color = hsvToColor(hsv);
            paint();
        });
        hue.addEventListener('input', () => {
            hsv.hue = Number(hue.value);
            color = hsvToColor(hsv);
            paint();
        });
        hex.addEventListener('input', () => {
            if (!hex.validity.valid) return;
            color = `#${hex.value.replace(/^#/, '').toLowerCase()}`;
            hsv = colorToHsv(color);
            paint(false);
        });
        dialog.querySelector('[data-karaoke-reset]').addEventListener('click', () => {
            color = defaultKaraokeColor;
            hsv = colorToHsv(color);
            paint();
        });
        const isBackdrop = event => {
            if (event.target !== dialog) return false;
            const rect = dialog.getBoundingClientRect();
            return event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom;
        };
        dialog.addEventListener('pointerdown', event => { backdropDown = isBackdrop(event); });
        dialog.addEventListener('click', event => {
            if (event.target.closest('[data-karaoke-dismiss]') || (backdropDown && isBackdrop(event))) closeKaraokeColorPicker();
            backdropDown = false;
        });
        dialog.addEventListener('cancel', event => {
            event.preventDefault();
            closeKaraokeColorPicker();
        });
        dialog.addEventListener('submit', event => {
            event.preventDefault();
            event.stopPropagation();
            closeKaraokeColorPicker(color);
        });
        karaokeColorPicker = { dialog, trigger };
        root.append(dialog);
        paint();
        dialog.showModal();
    }
    function updatePlaybackModeControls() {
        const controls = $('#music-player .sp-player-controls');
        if (!controls) return;
        const { mode } = L.data();
        const shuffle = controls.querySelector('[data-music-action="shuffle"]');
        const repeatOne = controls.querySelector('[data-music-action="repeat-one"]');
        const repeat = controls.querySelector('[data-music-action="mode"]');
        shuffle.setAttribute('aria-pressed', String(mode === 'shuffle'));
        repeatOne.setAttribute('aria-pressed', String(mode === 'one'));
        repeat.toggleAttribute('data-repeat-active', mode === 'loop' || mode === 'one');
        repeat.setAttribute('aria-label', `切换播放模式，当前为${playbackModes[mode]}`);
        repeat.title = playbackModes[mode];
        repeat.innerHTML = icon(mode === 'one' ? 'repeatOne' : 'repeat');
    }
    async function setPlaybackMode(mode) {
        L.data().mode = mode;
        updatePlaybackModeControls();
        await L.save();
        if (L.data().mode === mode) toast(playbackModes[mode]);
    }
    function renderPlayer() {
        const t = player.current(), el = $('#music-player'); el.hidden = !ui.player || !t;
        syncModalInert();
        if (!t || !ui.player) return;
        const playing = ['playing', 'buffering'].includes(player.state.status);
        el.innerHTML = `<div class="sp-player-top">${ib('down', 'close-player', '收起播放器')}<div><p>${ui.together ? '一起听' : '正在播放'}</p><strong>${e(platforms[t.platform] || '音乐')} · ${e(t.platform === 'spotify' && !player.state.route ? '在 OVO 曲库找同版' : P.get(player.state.route || t.provider).name)}</strong></div>${ib('more', 'song-menu', '歌曲操作', `data-key="${e(t.key)}"`)}</div>`
            + (ui.lyrics ? renderLyrics() : trackImage(t, 'sp-player-art', t.name))
            + `<div class="sp-song-title"><div><h1>${e(t.name)}</h1>${artistByline(t)}</div>${ib(L.data().liked.includes(t.key) ? 'check' : 'plus', 'like-current', '收藏这首歌')}</div><div class="music-play-status" aria-live="polite">${e(player.state.error || statusText())}${player.state.status === 'error' ? '<button type="button" data-music-action="play">重试</button>' : ''}${t.platform === 'spotify' ? spotifyTrackLink(t) : player.state.status === 'error' ? '<button type="button" data-music-action="routes">切换线路</button>' : ''}${player.state.trial ? ' · 当前返回试听音源' : ''}</div><input id="music-seek" class="sp-progress" type="range" min="0" max="${player.audio?.duration || t.duration || 1}" value="${L.data().position}" aria-label="播放进度"><div class="sp-times"><span id="music-time">${format(L.data().position)}</span><span id="music-duration">${format(Number.isFinite(player.audio?.duration) ? player.audio.duration : t.duration)}</span></div>`
            + `<div class="sp-player-controls">
                <div>${ib('shuffle', 'shuffle', '随机播放', 'title="随机播放"')}${ib('repeatOne', 'repeat-one', '单曲循环', 'title="单曲循环"')}${ib('previous', 'previous', '上一首')}</div>
                <button type="button" class="sp-play" data-music-action="play" aria-label="${playing ? '暂停' : '播放'}">${icon(playing ? 'pause' : 'play')}</button>
                <div>${ib('next', 'next', '下一首')}${ib('repeat', 'mode', '切换播放模式')}</div>
            </div>`
            + `<div class="sp-player-tools">${t.platform === 'spotify' ? '<span></span>' : ib('together', 'together', '邀请角色一起听')}<label class="music-volume">${icon('volume')}<input id="music-volume" type="range" min="0" max="1" step="0.05" value="${L.data().volume}" aria-label="音量"></label><div>${ib('timer', 'timer', '定时停止')}${ib('queue', 'queue', '播放队列')}</div></div>
            <div class="sp-lyrics-card">
                <button type="button" data-music-action="lyrics"><span>${ui.lyrics ? '返回封面' : '歌词'}</span>${icon('expand')}</button>
                <button type="button" data-music-action="floating-lyrics" aria-pressed="${lyricPreferences().enabled}">悬浮歌词</button>
                <button type="button" data-music-action="lyric-style" aria-haspopup="dialog">歌词样式</button>
            </div>`;
        updatePlaybackModeControls();
        progress();
        preparePlayerCredits(t);
    }
    function progress() {
        const t = player.current();
        if (!root) return;
        updateFloatingLyrics();
        if (!t) return;
        const audio = player.audio;
        const position = audio?.src ? audio.currentTime : L.data().position || 0;
        const duration = Number.isFinite(audio?.duration) ? audio.duration : t.duration;
        if ($('#music-mini-progress')) $('#music-mini-progress').style.width = `${duration ? Math.min(100, position / duration * 100) : 0}%`;
        if ($('#music-seek') && document.activeElement !== $('#music-seek')) { $('#music-seek').max = duration || 1; $('#music-seek').value = position; }
        if ($('#music-time')) $('#music-time').textContent = format(position);
        if ($('#music-duration')) $('#music-duration').textContent = format(duration);
        const container = ui.lyrics ? $('#music-lyrics') : null;
        const index = container ? lyricIndexAt(player.state.lyric, position + player.state.lyricOffset) : -1;
        if (container && container.dataset.index !== String(index)) {
            container.dataset.index = index;
            container.querySelectorAll('[data-lyric-index]').forEach((b, i) => b.classList.toggle('current', i === index));
            const line = container.querySelector(`[data-lyric-index="${index}"]`);
            if (line && ui.follow) container.scrollTo({ top: line.offsetTop - container.offsetTop - container.clientHeight / 2 + line.clientHeight / 2, behavior: 'smooth' });
        }
    }
    function close() {
        lyricFontDialog?.close();
        closeKaraokeColorPicker();
        clearInterval(togetherClock);
        stopWatchingTogether();
        clearSpotifyPreview();
        closeComments(false);
        closeProviderPicker(false);
        stopWatchingPicker();
        $('#music-modal').hidden = true; $('#music-sheet').replaceChildren(); sheetReturn = null;
        $('#music-sheet').classList.remove('music-together-sheet');
        syncModalInert();
        const trigger = lastFocus === playerSongMenu ? $(playerSongMenu)
            : lastFocus?.isConnected ? lastFocus
            : lastFocus?.dataset.musicAction === 'song-menu' ? $(`#music-content [data-music-action="song-menu"][data-key="${CSS.escape(lastFocus.dataset.key)}"]`)
            : lastFocus?.dataset.musicAction === 'together' ? $(ui.player ? '#music-player [data-music-action="together"]' : '#music-mini [data-music-action="together"]')
            : lastFocus?.dataset.musicAction === 'lyric-style' ? $('#music-player [data-music-action="lyric-style"]')
            : lastFocus?.dataset.musicAction === 'settings' ? $('#music-content [data-music-action="settings"]') : null;
        lastFocus = null;
        trigger?.focus({ preventScroll: true });
    }
    const activePickerForm = () => $('#music-provider-form') || $('#music-source-form, #music-spotify-settings-form, #music-spotify-import-form');
    function dismiss() {
        if (activePickerForm()?.dataset.saving) return;
        if (lyricFontDialog) lyricFontDialog.close();
        else if (karaokeColorPicker) closeKaraokeColorPicker();
        else if (comments) closeComments();
        else if ($('#music-provider-picker')) closeProviderPicker();
        else if ($('#music-spotify-import-form')) actions['spotify-import-back']();
        else close();
    }
    function modal(title, body, trigger = document.activeElement) {
        clearInterval(togetherClock);
        stopWatchingTogether();
        $('#music-sheet').classList.remove('music-together-sheet');
        closeProviderPicker(false);
        stopWatchingPicker();
        if ($('#music-modal').hidden) lastFocus = trigger;
        $('#music-sheet').setAttribute('aria-label', title);
        $('#music-sheet').innerHTML = `<div class="sp-handle"></div><div class="sp-sheet-heading"><h2>${e(title)}</h2>${ib('close', 'close', '关闭')}</div>${body}`;
        $('#music-modal').hidden = false;
        syncModalInert();
        $('#music-sheet').querySelector('button,input,select')?.focus();
    }
    function openDetail(kind, item, trigger, track) {
        const previous = { page: ui.page, player: ui.player, lyrics: ui.lyrics, follow: ui.follow, trackKey: player.current()?.key,
            scroll: $('#music-content').scrollTop, playerScroll: $('#music-player').scrollTop,
            trigger: trigger.dataset.musicAction === 'artist-credit'
                ? `#music-player [data-credit-name="${CSS.escape(item.name)}"]`
                : `#music-search-results [data-catalog-id="${CSS.escape(item.id)}"]` };
        detailPage = { kind, previous, parent: detailPage, track, credit: item, artist: P.isNeteaseId(item.id) ? item : null,
            entry: item, tracks: [], choices: [], loading: true, error: '', page: 0, more: false };
        ui.page = 'detail';
        ui.player = false;
        close();
        render();
        $('#music-content').scrollTop = 0;
        $('[data-music-action="detail-back"]').focus({ preventScroll: true });
        return kind === 'artists' ? loadArtistPage(detailPage) : loadCollectionPage(detailPage);
    }
    function backFromDetail() {
        const { previous, parent, controller } = detailPage;
        controller?.abort();
        detailPage = parent;
        Object.assign(ui, { page: previous.page, player: previous.player, lyrics: previous.lyrics, follow: previous.follow });
        render();
        $('#music-content').scrollTop = previous.scroll;
        if (ui.player) $('#music-player').scrollTop = previous.playerScroll;
        const trigger = !ui.player || player.current()?.key === previous.trackKey ? $(previous.trigger) : null;
        (trigger || (ui.player ? $('.music-artist-byline button, #music-player [data-music-action="close-player"]') : $('#music-query')))?.focus({ preventScroll: true });
    }
    function refreshDetail(page) {
        if (page !== detailPage) return;
        const scroller = $('#music-content');
        const scroll = scroller.scrollTop;
        $('[data-music-detail]').innerHTML = detailContent(page);
        scroller.scrollTop = scroll;
    }
    async function loadArtistPage(page) {
        page.controller?.abort();
        page.controller = new AbortController();
        const { signal } = page.controller;
        page.loading = true;
        page.error = '';
        page.choices = [];
        refreshDetail(page);
        try {
            if (!page.artist) {
                const credits = await loadArtistCredits(page.track, signal);
                if (signal.aborted) return;
                const exact = credits.filter(credit => C.artistNameKey(credit.name) === C.artistNameKey(page.credit.name));
                if (exact.length === 1) page.artist = exact[0];
                else if (credits.length) {
                    page.choices = exact.length ? exact : credits;
                    return;
                } else throw new Error('这首歌暂未提供可定位的歌手资料');
            }
            const { id } = page.artist;
            const [profile, songs] = await Promise.allSettled([
                P.run('artist-detail', id, 'netease', { signal }),
                P.run('artist-tracks', id, 'netease', { signal })
            ]);
            if (signal.aborted) return;
            if (profile.status === 'fulfilled') page.artist = profile.value;
            if (songs.status === 'fulfilled') page.tracks = L.remember(songs.value.tracks);
            else throw new Error('热门歌曲暂时无法加载');
        } catch (error) {
            if (!signal.aborted) page.error = error.message;
        } finally {
            if (!signal.aborted) {
                page.loading = false;
                refreshDetail(page);
            }
        }
    }
    async function loadCollectionPage(page) {
        if (page.loading && page.controller) return;
        page.controller = new AbortController();
        const { signal } = page.controller;
        const nextPage = page.page + 1;
        page.loading = true;
        page.error = '';
        refreshDetail(page);
        try {
            const result = await P.loadCollection(page.kind, page.entry.id, { signal, page: nextPage });
            if (signal.aborted) return;
            const songs = new Map(page.tracks.map(track => [track.key, track]));
            for (const track of L.remember(result.tracks)) songs.set(track.key, track);
            page.tracks = [...songs.values()];
            page.entry = { ...result.entry, cover: result.entry.cover || page.entry.cover, byline: result.entry.byline || page.entry.byline };
            page.page = nextPage;
            page.more = result.more;
        } catch (_) {
            if (!signal.aborted) page.error = '曲目暂时无法加载';
        } finally {
            if (!signal.aborted) {
                page.loading = false;
                refreshDetail(page);
            }
        }
    }
    function nav(page, list) {
        while (detailPage) {
            detailPage.controller?.abort();
            detailPage = detailPage.parent;
        }
        ui.page = page; if (list) ui.list = list; ui.player = false; close(); render(); $('#music-content').scrollTop = 0;
    }
    async function loadHome() {
        if (homeLoading) return;
        homeLoading = true; homeError = ''; if (ui.page === 'home') render();
        try {
            const result = await P.run('playlist', '3778678', 'netease'); popular = L.remember(result.tracks.slice(0, 60));
        } catch (error) { homeError = error.message; }
        finally { homeLoading = false; if (ui.page === 'home') render(); }
    }
    function showSearchResults() {
        const results = $('#music-search-results');
        if (results) results.innerHTML = searchResults();
    }
    function updateSearchGroup(group) {
        const content = $(`[data-search-group="${CSS.escape(group.source)}"]`);
        if (!content) return;
        content.innerHTML = searchGroupContent(group);
        if (group.catalog) return;
        const count = searchTracks().length;
        $('#music-search-count').textContent = count;
        $('#music-search-summary').hidden = count === 0;
    }
    function savedArtistMatches(query) {
        const matches = new Map();
        for (const track of L.data().tracks) {
            if (track.platform !== 'netease') continue;
            for (const credit of track.artists || []) {
                if (P.isNeteaseId(credit.id) && P.matchesArtist(credit, query)) matches.set(credit.id, credit);
            }
        }
        return [...matches.values()];
    }
    async function loadSearchGroup(group, signal) {
        const page = group.page + 1;
        try {
            const result = group.catalog ? await P.searchCatalog(group.catalog, submittedQuery, { signal, page }) : await P.run(group.operation, submittedQuery, group.source, { signal, page });
            if (signal.aborted) return;
            group.emptyMessage = result.emptyProviders?.length ? `${result.emptyProviders.join('、')}未返回歌曲` : '';
            if (result.incomplete) {
                const type = catalogLabels[group.catalog] || '歌曲';
                group.error = group.emptyMessage
                    ? `${group.emptyMessage}，部分线路暂不可用`
                    : `可用线路没有找到${page === 1 ? '相关' : '更多'}${type}，部分线路暂不可用`;
                return;
            }
            if (group.catalog) {
                const entries = new Map(group.entries.map(item => [item.id, item]));
                for (const item of result.entries) entries.set(item.id, item);
                group.entries = [...entries.values()];
                group.page = page;
                group.more = result.more;
                return;
            }
            const byKey = new Map(group.tracks.map(t => [t.key, t]));
            for (const track of L.remember(result.tracks)) byKey.set(track.key, track);
            group.tracks = [...byKey.values()];
            Object.assign(group.matches, result.matches);
            group.page = page;
            group.more = result.more ?? result.tracks.length >= 30;
        } catch (error) {
            if (!signal.aborted) group.error = `${group.catalog ? `在线${catalogLabels[group.catalog]}搜索暂时不可用` : '音乐搜索失败'}。${error.message}`;
        } finally {
            if (!signal.aborted) {
                group.loading = false;
                updateSearchGroup(group);
            }
        }
    }
    async function search() {
        searchController?.abort();
        searchGroups.clear();
        const catalog = catalogMode();
        submittedQuery = catalog ? ui.query.trim().slice(0, 120) : ui.query.trim();
        const sources = searchSources();
        if (!submittedQuery || !sources.length) {
            showSearchResults();
            return;
        }
        searchController = new AbortController();
        const { signal } = searchController;
        const operation = ui.searchMode === 'lyrics' ? 'lyric-search' : 'search';
        const entries = catalog === 'artists' ? savedArtistMatches(submittedQuery) : [];
        for (const source of sources) searchGroups.set(source, { source, operation, catalog, tracks: [], matches: {}, entries, page: 0, loading: true });
        showSearchResults();
        await Promise.all([...searchGroups.values()].map(group => loadSearchGroup(group, signal)));
    }
    function loadMoreSearch(source) {
        const group = searchGroups.get(source);
        if (!group || group.loading || (!group.more && !group.error)) return;
        group.error = '';
        group.loading = true;
        updateSearchGroup(group);
        return loadSearchGroup(group, searchController.signal);
    }
    function resetSearch() {
        searchController?.abort();
        searchGroups.clear();
        showSearchResults();
    }
    function changeSearchMode(button) {
        const mode = button.dataset.mode;
        if (mode === ui.searchMode) return;
        ui.searchMode = mode;
        resetSearch();
        $('#music-content').innerHTML = renderSearch();
        $(`[data-music-action="search-mode"][data-mode="${CSS.escape(mode)}"]`)?.focus();
    }
    function refreshSearchSources() {
        const trigger = $('#music-source');
        if (trigger) {
            $('#music-source-value').textContent = sourceSummary();
            trigger.disabled = $('#music-search-form button[type="submit"]').disabled = !db.musicSettings.sources.length;
        }
        resetSearch();
    }
    function openSourcePicker() {
        const available = P.searchSources();
        if (!available.length) return;
        modal('搜索曲库', `<form id="music-source-form">
            ${available.map(source => `<label class="sp-option"><span>${e(sourceName(source))}</span><input type="checkbox" class="sp-radio" name="source" value="${e(source)}" ${db.musicSettings.sources.includes(source) ? 'checked' : ''}></label>`).join('')}
            <p id="music-source-error" class="music-error" role="alert" hidden></p>
            <button type="submit" class="sp-primary music-full-button">完成</button>
        </form>`);
        $('#music-sheet').scrollTop = 0;
        watchPickerClose();
    }
    async function saveSearchSources(form) {
        if (form.dataset.saving) return;
        const next = new FormData(form).getAll('source');
        if (!next.length) return;
        const { sources, source } = db.musicSettings;
        if (next.length === sources.length && next.every(id => sources.includes(id))) { close(); return; }
        const error = $('#music-source-error');
        setPickerSaving(form, true);
        error.hidden = true;
        L.setSearchSources(next);
        try {
            await L.save(['musicSettings']);
        } catch (failure) {
            Object.assign(db.musicSettings, { sources, source });
            setPickerSaving(form, false);
            error.textContent = failure.message;
            error.hidden = false;
            form.querySelector('[type="submit"]').focus();
            return;
        }
        refreshSearchSources();
        if (form.isConnected) close();
    }
    function character() { return db.characters?.find(c => c.id === ui.together?.id); }
    function startTogether(id, trigger) {
        ui.together?.controller?.abort();
        ui.together = { id, startedAt: Date.now(), messages: [], lastBubbleId: 0, draft: '', busy: false };
        mini(); renderPlayer(); together(trigger);
    }

    function togetherReplyTexts(content) {
        const parts = getMixedContent(content);
        const hasMessage = parts.some(part => part.type === 'text' && readChatMessageText(part.content) !== null && content.includes(part.content));
        if (!hasMessage) return [content];
        return parts.map(part => (part.type === 'text' ? readChatMessageText(part.content) : null) ?? part.content).filter(Boolean);
    }

    function togetherReplyBubble(part, chat) {
        const bilingual = chat.bilingualModeEnabled && readChatBilingualText(part.text);
        if (!bilingual) return `<p class="sp-conversation">${e(part.text)}</p>`;

        const { original, translation } = bilingual;
        const style = chat.bilingualBubbleStyle;
        if (style === 'inner' || style === 'inner-no-line') {
            return `<div class="sp-conversation"><span>${e(original)}</span><span class="music-together-translation-inner${style === 'inner' ? ' has-divider' : ''}">${e(translation)}</span></div>`;
        }

        const expanded = part.expanded ?? (chat.autoExpandTranslation === true);
        return `<div class="music-together-translated">
            <button type="button" class="sp-conversation music-together-translation-toggle" data-music-action="together-translation" aria-label="${e(original)} · 中文译文" aria-controls="${part.id}" aria-expanded="${expanded}">${e(original)}</button>
            <p id="${part.id}" class="music-together-translation-text"${expanded ? '' : ' hidden'}>${e(translation)}</p>
        </div>`;
    }

    function togetherMessages(session) {
        const chat = character();
        return session.messages.map(message => {
            if (message.parts && chat) return message.parts.map(part => togetherReplyBubble(part, chat)).join('');
            const style = message.role === 'system' ? 'sp-muted' : 'sp-conversation' + (message.role === 'user' ? ' music-user-message' : '');
            return `<p class="${style}">${e(message.content)}</p>`;
        }).join('');
    }

    function toggleTogetherTranslation(button) {
        const id = button.getAttribute('aria-controls');
        const part = ui.together?.messages.flatMap(message => message.parts || []).find(item => item.id === id);
        const translation = document.getElementById(id);
        if (!part || !translation) return;

        part.expanded = translation.hidden;
        translation.hidden = !part.expanded;
        button.setAttribute('aria-expanded', String(part.expanded));
    }

    const togetherPlaybackStatus = () => statusText() || (player.state.status === 'playing' ? '正在播放' : '待播放');

    function togetherTrack() {
        const t = player.current();
        if (!t) return '<p class="sp-muted">选择一首歌，开始收听</p>';
        const error = player.state.error;
        const retry = error ? `<div class="music-together-retry"><span role="status">${e(error)}</span><button type="button" data-music-action="play">重试播放</button></div>` : '';
        return `<div class="sp-person">${trackImage(t)}<span><strong>${e(t.name)}</strong><small>${e(t.artist)} · ${e(togetherPlaybackStatus())}</small></span></div>${retry}`;
    }

    function stopWatchingTogether() {
        togetherCloseWatcher?.destroy();
        togetherCloseWatcher = null;
    }

    function updateTogetherClock() {
        const clock = $('#music-together-clock');
        if (clock && ui.together) clock.textContent = '一起听了 ' + format((Date.now() - ui.together.startedAt) / 1000);
    }

    function pairName(value) {
        const name = C.text(value,80).trim();
        return /^(你|您|你们|我|TA|他|她|用户|角色|玩家|对方)$/i.test(name) ? '' : name;
    }

    function sharedList(c) {
        return c && L.data().playlists.find(p => p.sharedWith === c.id);
    }

    function sharedMarkup(c) {
        const list = sharedList(c);
        const current = player.current();
        const addCurrent = current && current.platform !== 'spotify' && !list?.keys.includes(current.key);
        const rows = (list?.keys || []).map(key => {
            const t = L.find(key);
            if (!t) return '';
            const note = list.contributions?.find(n => n.key === key);
            const by = note ? pairName(note.role === 'char' ? c.realName : c.myName) : '';
            const detail = [by && by + '添加', note?.reason].filter(Boolean).join(' · ');
            return `<div class="sp-pair-song"><button type="button" data-music-action="pair-play" data-key="${e(key)}">
                <strong>${e(t.name)}</strong><small>${e(t.artist)}</small><small>${e(detail)}</small></button>
                <button type="button" data-music-action="pair-remove" data-key="${e(key)}" aria-label="移除${e(t.name)}">移除</button></div>`;
        }).join('');
        return `<summary>共同歌单 · ${list?.keys.length || 0} 首</summary><div class="sp-pair-body">
            <p class="sp-muted">一起听时双方都能增删这份歌单。仅保存在 OVO，可在音乐库中找到。</p>
            ${list ? '' : '<button type="button" class="sp-outline" data-music-action="pair-create">创建共同歌单</button>'}
            ${addCurrent ? '<button type="button" class="sp-outline" data-music-action="pair-add">加入当前歌曲</button>' : ''}
            <div class="sp-pair-rows">${rows}</div></div>`;
    }

    function refreshPair(c) {
        const panel = $('#music-pair-list');
        if (!panel || c !== character()) return;
        const top = panel.querySelector('.sp-pair-rows')?.scrollTop || 0;
        const focused = panel.contains(document.activeElement);
        panel.innerHTML = sharedMarkup(c);
        panel.querySelector('.sp-pair-rows').scrollTop = top;
        if (focused) panel.querySelector('summary').focus({preventScroll:true});
    }

    const pairSaving = new Set();
    async function changePair(c, action, track, actor, reason='') {
        if (!c?.id || !db.characters.includes(c) || pairSaving.has(c.id)) return;
        const existing = sharedList(c);
        if (!existing && action === 'remove') return;
        const owners = [c.myName,c.realName].map(pairName).filter(Boolean).join('和');
        const list = existing || {id:L.uid(), sharedWith:c.id, name:owners ? owners+'的共同歌单' : '共同歌单',
            description:'一起听 · 共同歌单', cover:'', keys:[], contributions:[]};
        if (action === 'create' && existing) return;
        if (action !== 'create' && (!track || track.platform === 'spotify')) return;
        if (action === 'add' && list.keys.includes(track.key)) return '《'+track.name+'》已经在共同歌单中。';
        if (action === 'remove' && !list.keys.includes(track.key)) return;
        const previous = {...list};
        const name = pairName(actor === 'char' ? c.realName : c.myName);
        pairSaving.add(c.id);
        try {
            if (action !== 'create') {
                const key = track.key;
                list.keys = list.keys.filter(k=>k!==key);
                list.contributions = (list.contributions||[]).filter(n=>n.key!==key);
                if (action === 'add') {
                    if (!L.find(key) && !L.remember([track])[0]) throw Error('歌曲不可用');
                    list.keys.push(key);
                    list.contributions.push({key,role:actor,name,reason:C.text(reason,120),at:Date.now()});
                }
            }
            list.updatedAt=Date.now();
            if (!existing) L.data().playlists.unshift(list);
            await L.save();
        } catch (error) {
            if (!existing) L.data().playlists = L.data().playlists.filter(p=>p!==list);
            else Object.assign(list,previous);
            throw error;
        } finally { pairSaving.delete(c.id); }
        refreshPair(c);
        if (action === 'create') return '共同歌单已创建。';
        const title='《'+track.name+'》';
        if (!name) return title+(action==='add'?'已加入共同歌单。':'已从共同歌单移除。');
        return name+(action==='add'?'把'+title+'加入了共同歌单。':'从共同歌单移除了'+title+'。');
    }

    async function pairButton(action,key) {
        const c=character(), session=ui.together;
        const song=key?L.find(key):player.current();
        if (!c || !session) return;
        if (action==='play') {
            const keys=sharedList(c)?.keys || [];
            if (keys.includes(key)) await playSelectedTrack(key,keys.slice());
            return;
        }
        const result=await changePair(c,action,song,'user');
        if (result && session===ui.together) {
            session.messages.push({role:'system',content:result});
            refreshTogether(session,true);
        }
    }

    async function rolePair(control, signal, currentSong) {
        const c = character(), session=ui.together;
        if (!c) return;
        const op=control.action.slice(5);
        const name=C.text(control.song,250).trim(), artist=C.text(control.artist,250).trim();
        let song;
        if (op==='remove') {
            const choices=(sharedList(c)?.keys || []).map(L.find).filter(t=>t && t.name===name && (!artist || t.artist===artist));
            if (choices.length!==1) return '没有唯一匹配的歌曲，共同歌单未改动。';
            song=choices[0];
        } else if (op==='add') {
            if (!name || (name===currentSong?.name && (!artist || artist===currentSong.artist))) song=currentSong;
            else song=await findSharedTrack(name,artist,{sources:['netease'],signal});
        }
        if (signal.aborted || session!==ui.together || character()!==c || !$('#music-together-form')) return;
        return changePair(c,op,song,'char',control.reason);
    }

    function together(trigger) {
        const c = character(), session = ui.together;
        if (!c) {
            ui.together = null;
            modal('邀请角色一起听', `<div class="music-together-picker"><p class="sp-muted">选择一位角色，分享正在播放的音乐。</p>${(db.characters || []).map(person => `<button type="button" class="sp-person music-person-button" data-invite="${e(person.id)}">${avatar(person)}<span><strong>${e(person.realName || person.name)}</strong><small>开始一起听</small></span></button>`).join('') || empty('先在联系人中添加一个角色')}</div>`, trigger);
            watchTogetherClose();
            return;
        }

        const me = c.myAvatar ? img(c.myAvatar, 'music-avatar', '') : '<span class="sp-avatar music-me-avatar">我</span>';
        const name = c.realName || c.name || '';
        const waves = '<span class="music-together-wave"><i></i><i></i><i></i><i></i></span>';
        modal('一起听', `<div class="music-together-content">
            <div class="music-together-hero">
                <div class="sp-together-pair">
                    <span class="music-together-person">${me}<small>${e(c.myName || '我')}</small></span>
                    <span class="music-together-signal" aria-hidden="true">${waves}<span>♥</span>${waves}</span>
                    <span class="music-together-person">${avatar(c)}<small>${e(name)}</small></span>
                </div>
                <p id="music-together-clock" class="sp-muted"></p>
            </div>
            <div class="music-together-track">${sharedTrackMarkup = togetherTrack()}</div>
            <details id="music-pair-list">${sharedMarkup(c)}</details>
            <div class="music-conversations" role="log" aria-label="一起听聊天记录">${togetherMessages(session)}</div>
            <form id="music-together-form"><input id="music-together-question" class="sp-field" maxlength="1000" value="${e(session.draft)}" placeholder="聊聊这首歌" aria-label="一起听聊天内容"><button type="submit" class="sp-primary" ${session.busy ? 'disabled' : ''}>${session.busy ? '回复中…' : '发送'}</button></form>
            <div class="music-together-actions"><button type="button" data-music-action="share-chat">${icon('share')}<span>分享到聊天</span></button><button type="button" data-music-action="end-together"><span>结束一起听</span></button></div>
        </div>`, trigger);
        $('#music-sheet').classList.add('music-together-sheet');
        watchTogetherClose();
        updateTogetherClock();
        clearInterval(togetherClock);
        togetherClock = setInterval(updateTogetherClock, 1000);
        const log = $('.music-conversations');
        log.scrollTop = log.scrollHeight;
    }

    function watchTogetherClose() {
        if (typeof window.CloseWatcher !== 'function') return;
        togetherCloseWatcher = new CloseWatcher();
        togetherCloseWatcher.addEventListener('close', dismiss);
    }

    function refreshTogether(session, scrollToLast = false) {
        if (ui.together !== session || !$('#music-together-form')) return;
        const log = $('.music-conversations');
        const scrollTop = log.scrollTop;
        const nearBottom = log.scrollHeight - log.clientHeight - scrollTop < 24;
        const active = document.activeElement;
        const focusedTranslation = log.contains(active) && active.getAttribute('aria-controls');
        log.innerHTML = togetherMessages(session);
        if (focusedTranslation) log.querySelector(`[aria-controls="${focusedTranslation}"]`)?.focus({ preventScroll: true });
        log.scrollTop = scrollToLast || nearBottom ? log.scrollHeight : scrollTop;
        const submit = $('#music-together-form button');
        submit.disabled = session.busy;
        submit.textContent = session.busy ? '回复中…' : '发送';
    }

    const togetherControls = new Set(['pause', 'resume', 'previous', 'next', 'change', 'pair-create', 'pair-add', 'pair-remove']);
    const togetherQueue = key => tracks([...new Set(L.data().queue)]).filter(track => track.key !== key && track.platform !== 'spotify');

    function readTogetherReply(result) {
        const lines = String(result || '').replace(/<think(?:ing)?>[\s\S]*?(?:<\/think(?:ing)?>|$)/gi, '').split(/\r?\n/);
        const commands = [];
        let fence = '';
        const content = lines.map(line => {
            const marker = line.match(/^\s*(`{3,}|~{3,})(.*)$/);
            if (marker) {
                if (!fence) fence = marker[1];
                else if (marker[1].startsWith(fence) && !marker[2].trim()) fence = '';
            }
            const command = line.trim().match(/^<music-control>(.*?)<\/music-control>$/i);
            if (command && !fence) commands.push(command[1]);
            return line.replace(/<music-control\b[^>]*(?:>[\s\S]*?(?:<\/music-control>|$)|$)|<\/music-control\s*>?/gi, '');
        }).join('\n').trim();
        let control;
        if (commands.length === 1 && commands[0].length < 1600) {
            try {
                const data = JSON.parse(commands[0]);
                if (togetherControls.has(data?.action)) control = data;
            } catch (_) { /* Invalid commands do not operate the player. */ }
        }
        return { content, control };
    }

    async function chooseTogetherTrack(control, current, signal) {
        const song = typeof control.song === 'string' ? C.text(control.song.trim(), 250) : '';
        const artist = typeof control.artist === 'string' ? C.text(control.artist.trim(), 400) : '';
        if (!song) {
            const queue = togetherQueue(current?.key);
            if (!queue.length) throw new Error('待播列表里没有其他歌曲，可以点名换歌。');
            return queue[Math.floor(Math.random() * queue.length)];
        }
        const nameKey = C.artistNameKey(song);
        if (!artist) {
            const matches = L.data().tracks.filter(track => track.platform !== 'spotify' && C.artistNameKey(track.name) === nameKey);
            if (matches.length && new Set(matches.map(track => C.artistNameKey(track.artist))).size === 1) return matches[0];
            throw new Error(`搜歌需要确认《${song}》的歌手。`);
        }
        return findSharedTrack(song, artist, { sources: db.musicSettings.sources, signal });
    }

    async function runTogetherControl(control, track, revision, signal, name) {
        const current = () => !signal.aborted && player.revision === revision && player.current()?.key === track?.key;
        if (!current() || !$('#music-together-form')) return;
        const action = control.action;
        if (action.startsWith('pair-')) return rolePair(control,signal,track);
        if (action === 'pause') {
            if (!track) return;
            const wasPlaying = ['playing', 'buffering', 'loading'].includes(player.state.status);
            player.pause();
            if (wasPlaying) return name ? `${name}暂停了播放。` : '播放已暂停。';
            return;
        }
        if (action === 'resume') {
            if (!track || ['playing', 'buffering', 'loading'].includes(player.state.status)) return;
            const played = await player.resume();
            if (played === player.revision && !signal.aborted) return name ? `${name}继续播放了《${track.name}》。` : `《${track.name}》已继续播放。`;
            return;
        }

        let played;
        if (action === 'change') {
            let selected;
            try { selected = await chooseTogetherTrack(control, track, signal); }
            catch (error) { if (current()) return error.message; return; }
            if (!current() || !$('#music-together-form')) return;
            if (selected.key === track?.key) return `正在播放《${selected.name}》。`;
            if (!L.find(selected.key)) L.remember([selected]);
            played = await playSelectedTrack(selected.key);
        } else {
            if (!track) return;
            if (action === 'next' && !L.data().queue.some(key => key !== track.key && L.find(key))) return '待播列表里没有下一首歌。';
            played = await (action === 'next' ? player.next(true) : player.previous());
        }
        const selected = player.current();
        if (played === player.revision && !signal.aborted && selected && selected.key !== track?.key) {
            return name ? `${name}换到了《${selected.name}》。` : `已换到《${selected.name}》。`;
        }
    }

    // Music conversations use the existing role configuration and stay in their own session.
    async function replyTogether() {
        if (player.current()?.platform === 'spotify') return;
        const c = character(), session = ui.together, input = $('#music-together-question'), question = input?.value.trim();
        if (!c || !session || session.busy || !question) return;
        const config = getApiConfigForFeature('chat', db.apiSettings, { character: c });
        if (!isApiConfigReady(config)) throw new Error('请先配置这个角色使用的聊天接口');
        session.messages.push({ role: 'user', content: question });
        session.draft = input.value = '';
        session.busy = true;
        session.controller = new AbortController();
        const { signal } = session.controller;
        const t = player.current();
        const revision = player.revision;
        const name = C.text(c.realName).trim() || C.text(c.name).trim();
        const messageLabel = name ? `${name}的消息` : '消息';
        const [minReply, maxReply] = getChatReplyCountRange(c);
        const listener = C.text(c.myName).trim();
        const queue = togetherQueue(t?.key).slice(0, 20).map(track => `${track.name}（${track.artist}）`).join('、');
        const prompt = [
            name ? `${name}${listener ? `和${listener}` : ''}正在一起听音乐。以${name}的身份回复。` : '一起听音乐正在进行。沿聊天中的身份回复。',
            `一起听的身份设定：${C.text(c.persona, 7000)}`,
            `${listener || '聊天身份'}的设定：${C.text(c.myPersona, 2000)}`,
            `当前歌曲：${t ? `${t.name}，歌手：${t.artist}，${togetherPlaybackStatus()}` : '尚未播放'}。`,
            t && player.state.lyricText ? `提供的歌词片段：${C.text(player.state.lyricText, 2000)}` : '',
            `待播列表中的其他歌曲：${queue || '暂无'}。`,
            `每次对话自然地发 ${minReply}-${maxReply} 条短消息，条数可以变化。每条单独写成 [${messageLabel}：{消息内容}]。`,
            c.bilingualModeEnabled ? `双语聊天模式下，外语优先使用${c.bilingualLanguage || '符合人设的外语'}。每条外语消息写成 [${messageLabel}：{外语原文}「中文翻译」]，译文和原文放在同一条。中文消息沿用普通格式。` : '',
            '聊天适合控制播放时，可以在回复里另起一行，最多发一条 <music-control>{"action":"pause"}</music-control>。pause 表示暂停，resume 表示继续播放，previous 和 next 分别表示上一首和下一首。',
            '「换首别的」用 change，「下一首」才用 next。换到指定歌曲用 <music-control>{"action":"change","song":"歌名","artist":"歌手"}</music-control>，按原文填写。没指定歌曲时，可以从待播列表挑一首，或用 <music-control>{"action":"change"}</music-control> 让播放器挑一首不同的歌。',
            '共同歌单只在 OVO 生效。可按喜好主动创建、添加或移除歌曲，与播放动作合计每轮至多一条。创建用 <music-control>{"action":"pair-create"}</music-control>。添加用 <music-control>{"action":"pair-add","song":"歌名","artist":"歌手","reason":"推荐原因"}</music-control>，省略歌名表示当前歌曲。移除用 pair-remove，必须写准确歌名和歌手。仅改共同歌单。',
            '共同歌单曲目（歌名和歌手，仅供参考）：' + JSON.stringify((sharedList(c)?.keys || []).slice(-80).map(L.find).filter(Boolean).map(t=>[t.name,t.artist])),
            '命令写在普通对话之外，不放进引号、代码块或思考内容。动作完成后由播放器给出结果，对话里不要提前说操作已完成。',
        ].filter(Boolean).join('\n');
        refreshTogether(session, true);
        input.focus({ preventScroll: true });
        try {
            const history = session.messages.slice(-12).map(({ role, content }) => ({ role, content }));
            const body = { model: config.model, messages: [{ role: 'system', content: prompt }, ...history], temperature: 0.7 };
            const result = await fetchAiResponse(config, body, getApiConfigHeaders(config), getApiConfigEndpoint(config), false, { signal }, { path: '音乐 › 一起听 › 回复听歌消息', chat: c });
            if (ui.together !== session || signal.aborted) return;
            const { content, control } = readTogetherReply(result);
            if (!content && !control) throw new Error('角色没有返回对话内容');
            if (content) {
                const reply = content.slice(0, 10000);
                const parts = togetherReplyTexts(reply).map(text => ({ text, id: `music-together-translation-${++session.lastBubbleId}` }));
                session.messages.push({ role: 'assistant', content: reply, parts });
            }
            if (control) {
                refreshTogether(session, true);
                const event = await runTogetherControl(control, t, revision, signal, name);
                if (event && !signal.aborted) session.messages.push({ role: 'system', content: event });
            }
            session.messages = session.messages.slice(-30);
        } finally { session.busy = false; refreshTogether(session); }
    }
    function option(iconName, title, action, attrs = '') { return `<button type="button" class="sp-option" data-music-action="${action}" ${attrs}>${icon(iconName)}<span>${e(title)}</span></button>`; }
    function providerSummary(providers) {
        return providers.length === 1 ? providers[0].name : `${providers[0].name} 等 ${providers.length} 项`;
    }
    function providerKeys(providers, drafts = new Map()) {
        return providers.filter(p => p.key).map(p => `<label class="music-form-label" for="music-key-${e(p.id)}">${e(p.name)} API Key</label>
            ${p.website ? externalLink(p.website, `前往 ${e(p.name)} 官网获取密钥`) : ''}
            <input id="music-key-${e(p.id)}" class="sp-field" type="password" autocomplete="off" data-provider-key="${e(p.id)}" value="${e(drafts.get(p.id) ?? db.musicSecrets[p.id] ?? '')}" placeholder="选填，留空不启用密钥">
            <button type="button" class="sp-outline" data-music-action="save-key" data-provider="${e(p.id)}">保存 Key</button>`).join('');
    }
    function spotifySettingsForm() {
        const { provider, keys, relay } = P.spotifySettings();
        return `<details class="music-spotify-settings" ${provider || relay ? 'open' : ''}><summary>Spotify 搜索设置</summary>
            <form id="music-spotify-settings-form">
                <p class="sp-muted">API 密钥用于让搜索计入自己的服务账号额度。各项均可留空，公开歌单仍可导入。</p>
                <label class="music-form-label" for="music-spotify-provider">Spotify 搜索服务</label>
                <select class="sp-field" id="music-spotify-provider"><option value="">关闭 Spotify 搜索</option>${P.spotifyProviders.map(p => `<option value="${p.id}"${p.id === provider ? ' selected' : ''}>${e(p.name)}</option>`).join('')}</select>
                ${P.spotifyProviders.map(p => `<label class="music-form-label" for="music-spotify-key-${p.id}">${e(p.name)} 密钥</label>
                    ${externalLink(p.website, `前往 ${e(p.name)} 获取密钥`)}
                    <p class="sp-muted">${e(p.note)}</p><input class="sp-field" id="music-spotify-key-${p.id}" type="password" autocomplete="off" maxlength="512" value="${e(keys[p.id] || '')}" placeholder="选填">`).join('')}
                <details class="music-spotify-relay" ${relay ? 'open' : ''}><summary>ScrapeSocial 可选转发与隐私说明</summary>
                    <p class="sp-muted">默认直连服务商。开启转发后，搜索词和 ScrapeSocial 密钥会经过填入的服务器。OVO 随附的转发程序只在当次请求中转交这些资料。第三方服务器的处理方式由其运营者决定，请只填写信任的地址。密钥只保存在当前浏览器，音乐备份不包含这些 Spotify 搜索设置。</p>
                    <a class="music-external-link" href="spotify-relay-deploy.zip" download>下载自部署包（含安卓 Termux 说明）</a>
                    <label class="music-form-label" for="music-spotify-relay">转发服务地址（选填）</label><input class="sp-field" id="music-spotify-relay" type="text" inputmode="url" maxlength="500" value="${e(relay)}" placeholder="留空即直连服务商">
                    ${typeof window.OVO_PUBLIC_BACKGROUND_URL === 'string' && window.OVO_PUBLIC_BACKGROUND_URL ? '<button type="button" class="sp-outline" data-music-action="spotify-use-ovo-relay">填入 OVO 服务器地址</button>' : ''}
                    <label class="sp-option"><span>我同意向此地址发送搜索词和 ScrapeSocial 密钥</span><input type="checkbox" class="sp-radio" id="music-spotify-relay-consent"${relay ? ' checked' : ''}></label>
                </details>
                <p class="music-error" id="music-spotify-settings-error" role="alert" hidden></p>
                <p class="sp-muted" id="music-spotify-settings-status" role="status"></p>
                <button type="submit" class="sp-outline">保存 Spotify 设置</button>
            </form></details>`;
    }
    async function saveSpotifySettings(form) {
        if (form.dataset.saving) return;
        const error = $('#music-spotify-settings-error'), status = $('#music-spotify-settings-status');
        error.hidden = true;
        status.textContent = '';
        const previous = P.spotifySettings();
        const keys = Object.fromEntries(P.spotifyProviders.map(({ id }) => [id, $(`#music-spotify-key-${id}`).value.trim()]));
        const provider = $('#music-spotify-provider').value;
        const entered = $('#music-spotify-relay').value.trim();
        const { sources, source } = db.musicSettings;
        try {
            const relay = entered ? P.spotifyRelayUrl(entered) : '';
            if (relay && !$('#music-spotify-relay-consent').checked) throw new Error('请阅读隐私说明并勾选同意，或清空转发地址');
            P.saveSpotifySettings({ provider, keys, relay });
            const justEnabled = provider && keys[provider] && !previous.keys[previous.provider];
            L.setSearchSources(justEnabled ? [...sources, 'spotify'] : sources);
            if (JSON.stringify(sources) !== JSON.stringify(db.musicSettings.sources)) {
                setPickerSaving(form, true);
                await L.save(['musicSettings']);
            }
            refreshSearchSources();
            status.textContent = provider && keys[provider] ? '已保存，可在歌曲搜索中选择 Spotify。' : '已保存，Spotify 搜索未启用。';
        } catch (failure) {
            try { P.saveSpotifySettings(previous); } catch (_) { /* The browser may block local storage. */ }
            Object.assign(db.musicSettings, { sources, source });
            error.textContent = failure.message;
            error.hidden = false;
            if (entered) $('#music-spotify-relay').closest('details').open = true;
        } finally { setPickerSaving(form, false); }
    }
    function settings() {
        const s = db.musicSettings, providers = P.selected();
        const floatingStyleOptions = Object.entries(floatingPlayerStyles).map(([style, label]) =>
            `<button type="button" class="sp-pill" data-music-action="floating-player-style" data-style="${style}" aria-pressed="${style === s.floatingPlayerStyle}">${label}</button>`).join('');
        modal('音乐设置', `<div class="music-theme-switch"><button type="button" class="sp-pill ${s.theme === 'light' ? 'active' : ''}" data-theme-choice="light">${icon('sun')}日间</button><button type="button" class="sp-pill ${s.theme === 'dark' ? 'active' : ''}" data-theme-choice="dark">${icon('moon')}夜间</button></div>
            <div class="music-form-label" id="music-floating-style-label">小窗样式</div>
            <div class="music-floating-style-options" role="group" aria-labelledby="music-floating-style-label" aria-busy="${floatingStyleSaving}">${floatingStyleOptions}</div>
            <label class="music-form-label" for="music-provider">音乐服务</label><button type="button" id="music-provider" class="sp-field" data-music-action="providers" aria-haspopup="dialog">${e(providerSummary(providers))}</button><p id="music-provider-url" class="sp-muted">${e(providers[0].url)}</p><div id="music-provider-keys">${providerKeys(providers)}</div><p class="sp-muted music-service-notice">OVO 是非营利项目。第三方服务均为自愿选用，使用费用由服务商按各自规则收取。OVO 不收取费用或分成，与这些服务没有商业合作关系。</p>${spotifySettingsForm()}<label class="music-form-label" for="music-quality">优先音质</label><select class="sp-field" id="music-quality"><option value="128" ${s.quality === 128 ? 'selected' : ''}>标准 · 128 kbps</option><option value="320" ${s.quality === 320 ? 'selected' : ''}>高品质 · 320 kbps</option><option value="999" ${s.quality >= 740 ? 'selected' : ''}>无损 · 可用时</option></select><label class="sp-option"><span>播放失败时尝试备用服务</span><input id="music-fallback" class="sp-radio" type="checkbox" ${s.fallback ? 'checked' : ''}></label><label class="sp-option"><span>语音播放时暂停音乐</span><input id="music-voice" class="sp-radio" type="checkbox" ${s.pauseOnVoice ? 'checked' : ''}></label>${option('add', '添加兼容音乐服务', 'custom-provider')}${option('download', '导入与导出', 'transfer')}`);
    }
    async function setFloatingPlayerStyle(button) {
        const { style } = button.dataset;
        const previous = db.musicSettings.floatingPlayerStyle;
        if (floatingStyleSaving || style === previous || !Object.hasOwn(floatingPlayerStyles, style)) return;
        floatingStyleSaving = true;
        button.parentElement.setAttribute('aria-busy', 'true');
        db.musicSettings.floatingPlayerStyle = style;
        try {
            await L.save(['musicSettings']);
        } catch (error) {
            db.musicSettings.floatingPlayerStyle = previous;
            throw error;
        } finally {
            floatingStyleSaving = false;
            const options = $('.music-floating-style-options');
            options?.setAttribute('aria-busy', 'false');
            options?.querySelectorAll('button').forEach(option => {
                option.setAttribute('aria-pressed', String(option.dataset.style === db.musicSettings.floatingPlayerStyle));
            });
            mini();
        }
    }
    function updateProviderOrder(form) {
        form.querySelectorAll('[name="provider"]').forEach(input => {
            const order = providerDraft.indexOf(input.value);
            input.checked = order >= 0;
            input.closest('label').querySelector('small').textContent = order === 0 ? '第 1 项 · 播放首选' : order > 0 ? `第 ${order + 1} 项` : '';
        });
        form.querySelector('[type="submit"]').disabled = !providerDraft.length;
    }
    function resetProviders(form) {
        providerDraft = [...L.defaultProviderIds];
        const defaultOptions = providerDraft.map(id => form.querySelector(`input[name="provider"][value="${id}"]`).closest('label'));
        form.querySelector('#music-provider-hint').after(...defaultOptions);
        form.querySelector('#music-provider-error').hidden = true;
        updateProviderOrder(form);
    }
    function openProviderPicker() {
        if ($('#music-provider-picker')) return;
        const providers = P.selected();
        providerDraft = providers.map(p => p.id);
        const choices = [...providers, ...P.all().filter(p => !providerDraft.includes(p.id))];
        $('#music-modal').insertAdjacentHTML('beforeend', `<div id="music-provider-picker" class="sp-modal">
            <button type="button" class="sp-scrim" data-music-action="close" aria-label="取消选择音乐服务" tabindex="-1"></button>
            <section id="music-provider-sheet" class="sp-sheet" role="dialog" aria-modal="true" aria-labelledby="music-provider-heading">
                <div class="sp-handle"></div><div class="sp-sheet-heading"><h2 id="music-provider-heading">音乐服务</h2>${ib('close', 'close', '关闭')}</div>
                <form id="music-provider-form" aria-describedby="music-provider-hint">
                    <p id="music-provider-hint" class="sp-muted">至少选择一项。搜索按勾选顺序尝试，第一项为播放首选。</p>
                    ${choices.map(p => `<label class="sp-option"><span>${e(p.name)} <small></small></span><input type="checkbox" class="sp-radio" name="provider" value="${e(p.id)}"></label>`).join('')}
                    <p id="music-provider-error" class="music-error" role="alert" hidden></p>
                    <div class="music-provider-actions">
                        <button type="button" class="sp-outline" data-music-action="providers-reset">重置</button>
                        <button type="submit" class="sp-primary">完成</button>
                    </div>
                </form>
            </section>
        </div>`);
        updateProviderOrder($('#music-provider-form'));
        syncModalInert();
        watchPickerClose();
        $('#music-provider-sheet .sp-sheet-heading button').focus();
    }
    function watchPickerClose(onClose = dismiss) {
        if (!window.CloseWatcher) return;
        pickerCloseWatcher = new CloseWatcher();
        pickerCloseWatcher.addEventListener('cancel', event => {
            if (activePickerForm()?.dataset.saving) event.preventDefault();
        });
        pickerCloseWatcher.addEventListener('close', onClose);
    }
    function stopWatchingPicker() {
        pickerCloseWatcher?.destroy();
        pickerCloseWatcher = null;
    }
    function syncModalInert() {
        const musicOptionsOpen = !$('#music-modal').hidden && (lastFocus === playerSongMenu || ['song-menu', 'transfer', 'settings', 'together', 'lyric-style'].includes(lastFocus?.dataset.musicAction) || !!$('#music-provider, #music-source-form, #music-spotify-import-form, .music-together-picker, .music-together-content'));
        const childOpen = !!comments || !!$('#music-provider-picker');
        $('#music-sheet').inert = $('#music-modal > .sp-scrim').inert = childOpen;
        $('#music-content').inert = $('.sp-dock').inert = ui.player || musicOptionsOpen;
        $('#music-player').inert = musicOptionsOpen;
    }
    function closeProviderPicker(restoreFocus = true) {
        const picker = $('#music-provider-picker');
        if (!picker) return;
        picker.remove();
        stopWatchingPicker();
        providerDraft = [];
        syncModalInert();
        if (restoreFocus) $('#music-provider')?.focus({ preventScroll: true });
    }
    function setPickerSaving(form, saving) {
        if (saving) form.dataset.saving = 'true';
        else delete form.dataset.saving;
        form.querySelectorAll('input, button, select').forEach(el => { el.disabled = saving; });
        if (saving) form.closest('[role="dialog"]').querySelector('.sp-sheet-heading button').focus({ preventScroll: true });
    }
    async function saveProviders(form) {
        if (!providerDraft.length || form.dataset.saving) return;
        const { providers, provider, sources, source } = db.musicSettings;
        const error = $('#music-provider-error');
        error.hidden = true;
        setPickerSaving(form, true);
        L.setProviders(providerDraft);
        try {
            await L.save(['musicSettings']);
        } catch (failure) {
            Object.assign(db.musicSettings, { providers, provider, sources, source });
            setPickerSaving(form, false);
            error.textContent = failure.message;
            error.hidden = false;
            form.querySelector('[type="submit"]').focus();
            return;
        }
        refreshSearchSources();
        if (!form.isConnected) return;
        const selected = P.selected();
        const keys = $('#music-provider-keys');
        const drafts = new Map([...keys.querySelectorAll('[data-provider-key]')].map(input => [input.dataset.providerKey, input.value]));
        keys.innerHTML = providerKeys(selected, drafts);
        $('#music-provider-url').textContent = selected[0].url;
        $('#music-provider').textContent = providerSummary(selected);
        closeProviderPicker();
    }
    function transfer() {
        modal('导入与导出', option('link', '导入在线歌曲／歌单', 'import-link') + option('link', '导入 Spotify 公开歌单', 'spotify-import') + option('folder', '导入本地歌曲、歌词与封面', 'local-import') + option('download', '导入音乐资料', 'import-data') + option('upload', '导出音乐资料', 'export-all'));
    }
    function spotifyImport() {
        clearSpotifyPreview();
        modal('导入 Spotify 公开歌单', `<form id="music-spotify-import-form">
            <label class="music-form-label" for="music-spotify-playlist">Spotify 公开歌单链接</label>
            <input class="sp-field" id="music-spotify-playlist" required inputmode="url" maxlength="3000" placeholder="粘贴 Spotify 分享链接">
            <p class="sp-muted">公开链接会发给「把你的歌单带走」读取曲目。${externalLink('https://playlistout.lengxiqwq.com/', '访问歌单服务')}</p>
            <button type="submit" class="sp-primary music-full-button">预览歌单</button>
            <p class="sp-muted" id="music-spotify-import-status" role="status"></p>
            <p class="music-error" id="music-spotify-import-error" role="alert" hidden></p>
            <div id="music-spotify-preview"></div>
            <button type="button" class="sp-outline" data-music-action="spotify-import-back">返回导入与导出</button>
        </form>`);
        $('#music-spotify-playlist').focus();
        watchPickerClose();
    }
    let spotifyImportRequest, spotifyImportResult;
    function clearSpotifyPreview() {
        spotifyImportRequest?.abort();
        spotifyImportResult = null;
        $('#music-spotify-preview')?.replaceChildren();
        const status = $('#music-spotify-import-status'), error = $('#music-spotify-import-error');
        if (status) status.textContent = '';
        if (error) error.hidden = true;
    }
    async function previewSpotifyPlaylist(form) {
        if (form.dataset.saving) return;
        clearSpotifyPreview();
        const { signal } = (spotifyImportRequest = new AbortController());
        const status = $('#music-spotify-import-status'), error = $('#music-spotify-import-error');
        status.textContent = '正在读取歌单…';
        try {
            const result = await P.loadSpotifyPlaylist($('#music-spotify-playlist').value, signal);
            if (!form.isConnected || signal.aborted) return;
            spotifyImportResult = result;
            status.textContent = result.partial ? `只读取到 ${result.tracks.length} 首，歌单显示 ${result.total} 首。可返回重试或导入已读曲目。` : `共 ${result.tracks.length} 首歌曲`;
            $('#music-spotify-preview').innerHTML = `<h3>${e(result.name)}</h3>${result.tracks.slice(0, 8).map(t => `<div class="sp-person">${trackImage(t)}<span><strong>${e(t.name)}</strong><small>${e(t.artist)}</small></span></div>`).join('')}
                <button type="button" class="sp-primary music-full-button" data-music-action="spotify-import-save">${result.partial ? '仅导入已读曲目' : '导入为我的歌单'}</button>`;
            $('[data-music-action="spotify-import-save"]').focus();
        } catch (failure) {
            if (!form.isConnected || signal.aborted) return;
            status.textContent = '';
            error.textContent = failure.message;
            error.hidden = false;
        }
    }
    async function saveSpotifyPlaylist(button) {
        const form = button.form, result = spotifyImportResult;
        if (!result || form.dataset.saving) return;
        const error = $('#music-spotify-import-error');
        error.hidden = true;
        form.dataset.saving = 'true';
        form.querySelectorAll('button,input').forEach(control => { control.disabled = true; });
        try {
            const imported = await L.importSpotifyPlaylist(result);
            if (form.isConnected) { nav('playlist', imported.id); toast('已导入 Spotify 歌单'); }
        } catch (failure) {
            if (form.isConnected) { error.textContent = failure.message; error.hidden = false; }
        } finally {
            delete form.dataset.saving;
            form.querySelectorAll('button,input').forEach(control => { control.disabled = false; });
            if (form.isConnected) button.focus();
        }
    }
    async function pick(accept, multiple = false) {
        return new Promise(resolve => {
            const input = document.createElement('input'); input.type = 'file'; input.accept = accept; input.multiple = multiple; input.hidden = true; document.body.append(input);
            const done = value => { input.remove(); resolve(value); };
            input.addEventListener('change', () => done([...input.files]), { once: true }); input.addEventListener('cancel', () => done([]), { once: true }); input.click();
        });
    }
    function exportDialog(playlist) {
        sheetReturn = playlist;
        modal('导出音乐资料', `<p class="sp-muted">${playlist ? '保存这个歌单中的歌曲资料。' : '保存歌单、收藏和歌曲资料。'}</p><label class="sp-option"><span>同时打包本地音频</span><input id="music-export-audio" class="sp-radio" type="checkbox"></label><button type="button" class="sp-primary music-full-button" data-music-action="export-confirm" ${playlist ? `data-playlist="${e(playlist)}"` : ''}>导出</button>`);
    }
    function playlistEditor(id = '') {
        const p = L.data().playlists.find(p => p.id === id);
        modal(p ? '编辑歌单' : '创建歌单', `<form id="music-playlist-form" data-id="${e(id)}"><label class="music-form-label" for="music-playlist-name">歌单名称</label><input id="music-playlist-name" class="sp-field" maxlength="100" value="${e(p?.name || '')}" placeholder="我的歌单" required><label class="music-form-label" for="music-playlist-description">简介</label><textarea id="music-playlist-description" class="sp-field" maxlength="1000">${e(p?.description || '')}</textarea><label class="music-form-label" for="music-playlist-cover">封面链接</label><input id="music-playlist-cover" class="sp-field" type="url" placeholder="https://" value="${e(p?.cover || '')}"><button type="submit" class="sp-primary music-full-button">保存歌单</button></form>`);
    }
    function songMenu(key, trigger) {
        const t = L.find(key); if (!t) return;
        const attrs = `data-key="${e(key)}"`;
        const fromPlayer = trigger.matches(playerSongMenu);
        const showLyricsTools = ui.lyrics && key === player.current()?.key && fromPlayer;
        const lyricsTools = showLyricsTools ? `<div class="music-lyrics-tools">
            <button type="button" data-music-action="translation">${translationLabel()}</button>
            <button type="button" data-music-action="lyric-sync">回到当前歌词</button>
            <label>偏移 <input id="music-lyric-offset" type="number" step="0.5" min="-30" max="30" value="${player.state.lyricOffset}" aria-label="歌词偏移秒数"> 秒</label>
        </div>` : '';
        modal(t.name, `<p class="sp-muted">${e(t.artist)}${t.album ? ' · ' + e(t.album) : ''}</p>` + option('heart', L.data().liked.includes(key) ? '取消喜欢' : '添加到已点赞的歌曲', 'like', attrs) + option('add', '加入歌单', 'add-to-playlist', attrs) + option('queue', '下一首播放', 'play-next', attrs) + (t.platform === 'spotify' ? spotifyTrackLink(t) : option('together', '邀请角色一起听', 'together') + option('share', '分享到角色聊天', 'share-chat', attrs))
            + (P.canLoadComments(t) ? option('chat', '歌曲评论', 'song-comments', attrs + ' aria-haspopup="dialog"') : '')
            + (L.data().playlists.some(p => p.id === ui.list) ? option('close', '从这个歌单移除', 'remove-from-list', attrs) : '') + (t.platform === 'local' ? option('trash', '删除本地歌曲', 'delete-local', attrs) : t.platform === 'spotify' ? '' : option('settings', '切换播放线路', 'routes', attrs))
            + lyricsTools, fromPlayer ? playerSongMenu : trigger);
        watchPickerClose();
    }
    const commentSorts = { hot: '最热', latest: '最新' };
    const commentThumb = '<path d="M7 10v10H3V10zM7 19c1 .6 2 .9 3 .9h6.7a2 2 0 0 0 2-1.6l1.2-6a2 2 0 0 0-2-2.4H14l.6-3.6A2 2 0 0 0 12.7 4h-.4L8 11"/>';
    const commentPerson = '<circle cx="12" cy="8" r="3.2"/><path d="M5 20v-1a7 7 0 0 1 14 0v1"/>';
    const commentExternal = '<path d="M13 5h6v6m0-6-8 8m6 0v5a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1h5"/>';
    const commentSvg = content => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${content}</svg>`;
    function openComments(trigger) {
        const track = L.find(trigger.dataset.key);
        if (comments || commentHistoryPending || !P.canLoadComments(track)) return;
        const sorts = Object.entries(commentSorts);
        $('#music-modal').insertAdjacentHTML('beforeend', `<div id="music-comments" class="sp-modal">
            <button type="button" class="sp-scrim" data-music-action="close" aria-label="关闭歌曲评论" tabindex="-1"></button>
            <section class="sp-sheet music-comments-sheet" role="dialog" aria-modal="true" aria-labelledby="music-comments-title" aria-describedby="music-comments-track">
                <div class="sp-handle"></div>
                <header class="music-comments-header">
                    <div class="sp-sheet-heading"><h2 id="music-comments-title">歌曲评论</h2>${ib('close', 'close', '关闭评论')}</div>
                    <div class="music-comments-track" id="music-comments-track">
                        ${trackImage(track, 'music-comments-cover')}
                        <div><strong>${e(track.name)}</strong><span>${e(track.artist)}</span></div>
                        <a href="https://music.163.com/#/song?id=${e(track.id)}" target="_blank" rel="noopener noreferrer" aria-label="在网易云查看歌曲评论">网易云 ${commentSvg(commentExternal)}</a>
                    </div>
                </header>
                <div class="music-comments-tabs" role="tablist" aria-label="评论排序">
                    ${sorts.map(([sort, label]) => `<button id="music-comment-tab-${sort}" type="button" role="tab" aria-selected="${sort === 'hot'}" tabindex="${sort === 'hot' ? 0 : -1}" aria-controls="music-comment-panel-${sort}" data-music-action="comment-sort" data-sort="${sort}">${label}</button>`).join('')}
                </div>
                ${sorts.map(([sort]) => `<section id="music-comment-panel-${sort}" class="music-comments-feed" role="tabpanel" aria-labelledby="music-comment-tab-${sort}" tabindex="0" ${sort === 'hot' ? '' : 'hidden'}>
                    <ul id="music-${sort}-comments" class="music-comment-list" role="list"></ul>
                    <p class="music-comments-status" role="status" tabindex="-1"></p>
                    <button type="button" class="sp-outline music-comments-more" data-music-action="comments-more" hidden></button>
                </section>`).join('')}
            </section>
        </div>`);
        const overlay = $('#music-comments');
        const pages = Object.fromEntries(sorts.map(([sort]) => [sort, {
            panel: overlay.querySelector(`#music-comment-panel-${sort}`),
            offset: 0, scroll: 0, loaded: false, seen: new Set()
        }]));
        const observer = new ResizeObserver(entries => {
            for (const { target: body } of entries) {
                const toggle = body.nextElementSibling;
                if (body.clientHeight && toggle.getAttribute('aria-expanded') === 'false') {
                    toggle.hidden = body.scrollHeight <= body.clientHeight + 1;
                }
            }
        });
        overlay.addEventListener('error', event => {
            if (event.target.matches('img[data-comment-avatar]')) event.target.remove();
        }, true);
        comments = { track, trigger, overlay, pages, observer, sort: 'hot' };
        syncModalInert();
        overlay.querySelector('.sp-sheet-heading button').focus({ preventScroll: true });
        if (!history.state?.ovoMusicComments) {
            try { history.pushState({ ...history.state, ovoMusicComments: true }, ''); }
            catch (error) { if (error.name !== 'SecurityError') throw error; }
        }
        if (window.CloseWatcher) {
            comments.watcher = new CloseWatcher();
            comments.watcher.addEventListener('close', () => closeComments());
        }
        return loadMoreComments();
    }
    function closeComments(restoreFocus = true) {
        if (!comments) return;
        const { trigger, overlay, pages, observer, watcher } = comments;
        comments = null;
        for (const page of Object.values(pages)) page.controller?.abort();
        observer.disconnect();
        watcher?.destroy();
        overlay.remove();
        syncModalInert();
        if (restoreFocus) trigger.focus({ preventScroll: true });
        if (history.state?.ovoMusicComments) {
            commentHistoryPending = true;
            history.back();
        }
    }
    const commentDate = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium' });
    const commentCount = new Intl.NumberFormat('zh-CN');
    const compactCommentCount = new Intl.NumberFormat('zh-CN', { notation: 'compact', maximumFractionDigits: 1 });
    function commentAvatar(item) {
        return `<span class="music-comment-avatar" aria-hidden="true">${commentSvg(commentPerson)}${item.avatar ? `<img src="${e(item.avatar)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-comment-avatar>` : ''}</span>`;
    }
    function commentRow(item, id) {
        const time = item.time ? new Date(item.time) : null;
        const likes = item.likes === null ? '' : `<span class="music-comment-likes" title="${commentCount.format(item.likes)} 个赞"><span class="music-sr-only">${commentCount.format(item.likes)} 个赞</span><span aria-hidden="true">${commentSvg(commentThumb)} ${compactCommentCount.format(item.likes)}</span></span>`;
        const quotes = item.quotes.length ? `<details class="music-comment-quotes">
            <summary>查看引用回复 ${icon('down')}</summary>
            <div class="music-comment-quote-list">${item.quotes.map(quote => `<div class="music-comment-quote">${commentAvatar(quote)}
                <div><strong>${e(quote.name)}</strong><p>${e(quote.content || '原评论不可见')}</p></div>
            </div>`).join('')}</div>
        </details>` : '';
        return `<li class="music-comment-row">
            ${commentAvatar(item)}
            <div class="music-comment-main">
                <div class="music-comment-meta">
                    <div><strong>${e(item.name)}</strong>${time ? `<time datetime="${time.toISOString()}">${commentDate.format(time)}</time>` : ''}</div>
                    ${likes}
                </div>
                <p class="music-comment-text is-collapsed" id="${id}">${e(item.content)}</p>
                <button type="button" class="music-comment-expand" data-music-action="comment-text" aria-controls="${id}" aria-expanded="false" hidden>展开全文</button>
                ${quotes}
            </div>
        </li>`;
    }
    function toggleCommentText(button) {
        const expanded = button.getAttribute('aria-expanded') === 'false';
        button.setAttribute('aria-expanded', String(expanded));
        button.textContent = expanded ? '收起全文' : '展开全文';
        button.previousElementSibling.classList.toggle('is-collapsed', !expanded);
    }
    function selectCommentSort(tab) {
        const state = comments;
        const sort = tab.dataset.sort;
        if (!state || !state.pages[sort] || state.sort === sort) return;
        const previous = state.pages[state.sort];
        const page = state.pages[sort];
        const oldTab = state.overlay.querySelector(`#music-comment-tab-${state.sort}`);
        previous.scroll = previous.panel.scrollTop;
        previous.panel.hidden = true;
        oldTab.setAttribute('aria-selected', 'false');
        oldTab.tabIndex = -1;
        tab.setAttribute('aria-selected', 'true');
        tab.tabIndex = 0;
        tab.focus({ preventScroll: true });
        state.sort = sort;
        page.panel.hidden = false;
        page.panel.scrollTop = page.scroll;
        if (!page.loaded && !page.controller) return loadMoreComments();
    }
    async function loadMoreComments() {
        const state = comments;
        if (!state) return;
        const { track, sort, pages, observer } = state;
        const page = pages[sort];
        if (page.controller) return;
        const { panel, offset, before, seen } = page;
        const status = panel.querySelector('[role="status"]');
        const button = panel.querySelector('[data-music-action="comments-more"]');
        const list = panel.querySelector('ul');
        const controller = new AbortController();
        page.controller = controller;
        status.textContent = '正在加载评论…';
        button.setAttribute('aria-disabled', 'true');
        try {
            const result = await P.loadComments(track, { sort, signal: controller.signal, offset, before });
            if (controller.signal.aborted) return;
            const next = result.items.filter(item => {
                if (!item.id) return true;
                if (seen.has(item.id)) return false;
                seen.add(item.id);
                return true;
            });
            const start = list.childElementCount;
            list.insertAdjacentHTML('beforeend', next.map((item, index) => commentRow(item, `music-comment-${sort}-${start + index}`)).join(''));
            for (let index = start; index < list.childElementCount; index++) {
                observer.observe(list.children[index].querySelector('.music-comment-text'));
            }
            page.loaded = true;
            page.offset = result.offset;
            page.before = result.before;
            const returnFocusToStatus = !result.more && document.activeElement === button;
            button.hidden = !result.more;
            button.textContent = '加载更多评论';
            status.textContent = !list.childElementCount ? '暂无评论' : result.more ? '' : '已显示全部评论';
            if (returnFocusToStatus) status.focus({ preventScroll: true });
        } catch (error) {
            if (controller.signal.aborted) return;
            status.textContent = '暂时无法加载评论';
            button.textContent = '重试';
            button.hidden = false;
        } finally {
            page.controller = null;
            button.removeAttribute('aria-disabled');
        }
    }
    async function confirm(message, title = '音乐') { return typeof customConfirm === 'function' ? customConfirm(message, title) : window.confirm(message); }
    const actions = {
        exit: () => {
            ui.player = false;
            close();
            if (!musicReturn || typeof openChatRoom !== 'function') { switchScreen('home-screen'); return; }
            const { characterId, messageId } = musicReturn;
            openChatRoom(characterId, 'private', { focusMessageId: messageId });
        },
        return: () => switchScreen('music-screen'),
        'floating-handle': () => {
            if (floating.dataset.style === 'cd') setFloatingControlsOpen(floatingControls.hidden);
            else actions.return();
        },
        'hide-float': () => {
            setFloatingControlsOpen(false);
            floatingDismissed = true;
            floating.hidden = true;
        },
        'floating-player-style': setFloatingPlayerStyle,
        home: () => nav('home'), search: () => nav('search'), library: () => nav('library'), recent: () => nav('playlist', 'recent'),
        'library-search': () => modal('搜索音乐库', `<input class="sp-field" id="music-library-query" type="search" placeholder="搜索歌曲、歌手或专辑" aria-label="搜索音乐库"><div id="music-library-results">${empty('输入关键词，搜索已保存的歌曲')}</div>`),
        theme: async () => { db.musicSettings.theme = db.musicSettings.theme === 'light' ? 'dark' : 'light'; render(); await L.save(['musicSettings']); },
        player: () => { ui.player = true; ui.lyrics = false; renderPlayer(); },
        'close-player': () => {
            if (musicReturn) { actions.exit(); return; }
            ui.player = false; renderPlayer();
        },
        'artist-credit': el => {
            const track = player.current();
            if (P.canLoadArtwork(track)) return openDetail('artists', { id: el.dataset.artistId, name: el.dataset.creditName }, el, track);
        },
        'catalog-result': el => {
            const group = searchGroups.get('netease');
            const item = group?.entries.find(entry => entry.id === el.dataset.catalogId);
            if (item) return openDetail(group.catalog, item, el);
        },
        'artist-choice': el => {
            const choice = detailPage.choices.find(artist => artist.id === el.dataset.catalogId);
            if (!choice) return;
            detailPage.artist = choice;
            $('[data-music-action="detail-back"]').focus({ preventScroll: true });
            return loadArtistPage(detailPage);
        },
        'artist-retry': () => loadArtistPage(detailPage),
        'detail-back': backFromDetail,
        'collection-more': () => loadCollectionPage(detailPage),
        'play-collection': () => {
            const keys = detailPage.tracks.map(track => track.key);
            if (keys.length) openQueuedTrack(keys[0], keys);
        },
        play: () => { if (['playing', 'buffering', 'loading'].includes(player.state.status)) player.pause(); else if (player.current()) void player.resume(); else toast('先选择一首歌曲'); },
        next: () => player.next(true), previous: player.previous,
        shuffle: () => setPlaybackMode(L.data().mode === 'shuffle' ? 'order' : 'shuffle'),
        'repeat-one': () => setPlaybackMode(L.data().mode === 'one' ? 'order' : 'one'),
        mode: () => {
            const modes = Object.keys(playbackModes);
            return setPlaybackMode(modes[(modes.indexOf(L.data().mode) + 1) % modes.length]);
        },
        lyrics: () => { ui.lyrics = !ui.lyrics; ui.follow = true; renderPlayer(); },
        'floating-lyrics': () => saveLyricPreferences({ enabled: !lyricPreferences().enabled }),
        'hide-lyrics': () => {
            const saved = saveLyricPreferences({ enabled: false });
            $('#music-player:not([hidden]) [data-music-action="floating-lyrics"]')?.focus({ preventScroll: true });
            return saved;
        },
        'lyric-style': openLyricStyle,
        'delete-lyric-font': deleteLyricFont,
        'karaoke-color': openKaraokeColorPicker,
        'reset-lyric-color': button => {
            $('#music-lyric-color').value = button.dataset.color;
            return saveLyricPreferences({ color: '' });
        },
        translation: el => { ui.translating = !ui.translating; el.textContent = translationLabel(); renderPlayer(); },
        'lyric-sync': () => { ui.follow = true; if ($('#music-lyrics')) delete $('#music-lyrics').dataset.index; close(); progress(); },
        close: dismiss, settings, providers: openProviderPicker, sources: openSourcePicker, transfer, together,
        'spotify-import': spotifyImport,
        'spotify-import-back': () => { clearSpotifyPreview(); transfer(); $('[data-music-action="spotify-import"]').focus(); },
        'spotify-import-save': saveSpotifyPlaylist,
        'spotify-use-ovo-relay': () => {
            $('#music-spotify-relay').value = P.spotifyRelayUrl(window.OVO_PUBLIC_BACKGROUND_URL);
            $('#music-spotify-relay-consent').checked = false;
            $('#music-spotify-relay-consent').focus();
        },
        'providers-reset': button => resetProviders(button.form),
        'pair-create': () => pairButton('create'),
        'pair-add': () => pairButton('add'),
        'pair-remove': el => pairButton('remove',el.dataset.key),
        'pair-play': el => pairButton('play',el.dataset.key),
        'together-translation': toggleTogetherTranslation,
        'end-together': () => { ui.together?.controller?.abort(); ui.together = null; close(); mini(); renderPlayer(); toast('已结束一起听'); },
        'share-chat': async el => {
            const t = L.find(el.dataset.key) || player.current(); if (!t) throw new Error('请先选择一首歌曲');
            const c = character(); if (!c) { together(); return; }
            const message = window.MusicTogetherChat.createShare(c, t);
            el.disabled = true;
            c.history ||= []; c.history.push(message);
            let saved = false;
            try {
                saved = await saveCharacter(c.id);
                if (!saved) throw new Error('分享到聊天时保存失败');
            } finally {
                el.disabled = false;
                if (!saved) c.history = c.history.filter(item => item !== message);
            }
            toast('已分享到角色聊天'); if (typeof renderChatList === 'function') renderChatList();
        },
        'reload-home': () => loadHome(),
        'search-more': el => loadMoreSearch(el.dataset.source), 'search-mode': changeSearchMode,
        'play-search': () => { const results = searchTracks(); if (results.length) { ui.player = true; void playSelectedTrack(results[0].key, results.map(t => t.key)); renderPlayer(); } },
        'play-list': () => { const p = listInfo(); if (p.keys[0]) { ui.player = true; void playSelectedTrack(p.keys[0], p.keys); renderPlayer(); } else toast('歌单里还没有歌曲'); },
        'song-menu': el => songMenu(el.dataset.key || player.current()?.key, el),
        'song-comments': openComments,
        'comment-sort': selectCommentSort,
        'comment-text': toggleCommentText,
        'comments-more': loadMoreComments,
        like: async el => { await L.like(el.dataset.key); close(); render(); },
        'like-current': async () => { if (player.current()) { await L.like(player.current().key); renderPlayer(); } },
        'add-to-playlist': el => { const key = el.dataset.key; modal('加入歌单', L.data().playlists.map(p => option('add', p.name, 'add-confirm', `data-id="${e(p.id)}" data-key="${e(key)}"`)).join('') + option('add', '创建歌单', 'create')); },
        'add-confirm': async el => { const p=L.data().playlists.find(p=>p.id===el.dataset.id);
            if (p?.sharedWith) {
                const owner=db.characters.find(c=>c.id===p.sharedWith);
                if (!owner) throw Error('没有找到共同歌单绑定的会话');
                const result=await changePair(owner,'add',L.find(el.dataset.key),'user');
                if (!result) throw Error('歌曲暂时不能添加');
                close(); render(); toast(result); return;
            }
            await L.add(el.dataset.id, [el.dataset.key]); close(); render(); toast('已加入歌单'); },
        'play-next': async el => { const d = L.data(); d.queue.splice(player.current() ? player.state.queueIndex + 1 : 0, 0, el.dataset.key); await L.save(); close(); toast('已加入下一首播放'); },
        'remove-from-list': async el => { const p = L.data().playlists.find(p => p.id === ui.list); if (p) { p.keys = p.keys.filter(k => k !== el.dataset.key); if (p.sharedWith) p.contributions=(p.contributions||[]).filter(n=>n.key!==el.dataset.key); await L.save(); close(); render(); } },
        'delete-local': async el => {
            const t = L.find(el.dataset.key); if (!t || !await confirm(`删除本地歌曲「${t.name}」及保存的音频？`, '删除本地歌曲')) return;
            if (player.current()?.key === t.key) { player.pause(); L.data().current = ''; ui.player = false; }
            await dexieDB.musicAssets.delete(t.assetId); db.musicLibrary = C.library({ ...L.data(), tracks: L.data().tracks.filter(x => x.key !== t.key) }); await L.save(); close(); render();
        },
        'add-songs': () => nav('search'), create: () => playlistEditor(),
        'playlist-menu': () => { const p = L.data().playlists.find(p => p.id === ui.list); modal('歌单选项', (p ? option('edit', '编辑歌单', 'edit-list') + option('queue', '调整歌曲顺序', 'sort-list') + option('trash', '删除歌单', 'delete-list') : '') + option('upload', '导出歌单', 'export-list')); },
        'edit-list': () => playlistEditor(ui.list),
        'sort-list': () => { const p = listInfo(); modal('调整歌曲顺序', tracks(p.keys).map((t, i) => `<div class="sp-track"><span class="sp-track-name">${e(t.name)}</span>${ib('up', 'list-up', '上移歌曲', `data-index="${i}"`)}</div>`).join('')); },
        'list-up': async el => { const p = L.data().playlists.find(p => p.id === ui.list), i = Number(el.dataset.index); if (p && i > 0 && i < p.keys.length) { [p.keys[i - 1], p.keys[i]] = [p.keys[i], p.keys[i - 1]]; await L.save(); actions['sort-list'](); } },
        'delete-list': async () => { const p = listInfo(); if (await confirm(`删除歌单「${p.name}」？歌曲文件和收藏会保留。`, '删除歌单')) { L.data().playlists = L.data().playlists.filter(x => x.id !== p.id); await L.save(); nav('library'); } },
        queue: () => modal('播放队列', `<div class="music-result-heading"><span>${L.data().queue.length} 首歌曲</span><button type="button" data-music-action="clear-queue">清除待播</button></div>${L.data().queue.map((k, i) => L.find(k) ? row(L.find(k), { queue: true, index: i }) : '').join('')}`),
        'queue-up': async el => { const d = L.data(), i = Number(el.dataset.index); if (i > 0 && i < d.queue.length) { [d.queue[i - 1], d.queue[i]] = [d.queue[i], d.queue[i - 1]]; if (player.state.queueIndex === i) player.state.queueIndex--; else if (player.state.queueIndex === i - 1) player.state.queueIndex++; await L.save(); actions.queue(); } },
        'queue-remove': async el => { const i = Number(el.dataset.index); if (i >= 0 && i < L.data().queue.length) { L.data().queue.splice(i, 1); if (i <= player.state.queueIndex) player.state.queueIndex = Math.max(-1, player.state.queueIndex - 1); await L.save(); actions.queue(); } },
        'clear-queue': async () => { L.data().queue = player.current() ? [player.current().key] : []; player.state.queueIndex = 0; await L.save(); actions.queue(); },
        routes: el => {
            const t = L.find(el.dataset.key) || player.current(); if (!t) return;
            modal('播放线路', P.all().filter(p => p.sources.includes(t.platform)).map(p => option('music', p.name, 'use-route', `data-key="${e(t.key)}" data-provider="${e(p.id)}"`)).join(''));
        },
        'use-route': el => { close(); ui.player = true; return player.play(el.dataset.key, { provider: el.dataset.provider, resume: true }); },
        timer: () => modal('定时停止', [15, 30, 60].map(n => `<button type="button" class="sp-option" data-music-timer="${n}">${n} 分钟</button>`).join('') + option('timer', '当前歌曲结束后', 'timer-end') + option('close', '取消定时', 'timer-cancel')),
        'timer-end': () => { player.state.timer = 0; player.state.endAfterSong = true; close(); toast('将在当前歌曲结束后停止'); },
        'timer-cancel': () => { player.state.timer = 0; player.state.endAfterSong = false; close(); toast('已取消定时停止'); },
        'local-import': async () => { const files = await pick('audio/*,.mp3,.m4a,.flac,.ogg,.wav,.aac,.opus,.lrc,image/png,image/jpeg,image/webp', true); if (!files.length) return; modal('正在导入', '<p class="sp-muted" role="status">正在保存音频与歌词…</p>'); const count = await L.importFiles(files); nav('playlist', 'local'); toast(`已导入或更新 ${count} 首歌曲`); },
        'import-link': () => modal('导入在线歌曲／歌单', `<form id="music-link-form"><label class="music-form-label" for="music-import-url">链接或 ID</label><input class="sp-field" id="music-import-url" placeholder="粘贴歌曲／歌单链接，或填写 ID" required><label class="music-form-label" for="music-import-kind">内容类型</label><select id="music-import-kind" class="sp-field"><option value="playlist">歌单</option><option value="song">单曲</option></select><label class="music-form-label" for="music-import-source">来源平台</label><select id="music-import-source" class="sp-field">${['netease', 'tencent', 'kugou', 'kuwo'].map(p => `<option value="${p}">${platforms[p]}</option>`).join('')}</select><button type="submit" class="sp-primary music-full-button">预览</button></form>`),
        'import-online-confirm': async () => { if (!importOnline) return; const item = importOnline; L.remember(item.tracks); const p = await L.create(item.name || '导入的歌单', item.tracks.map(t => t.key)); importOnline = null; nav('playlist', p.id); toast('已导入歌单'); },
        'import-data': async () => {
            const [file] = await pick('.json,application/json'); if (!file) return;
            if (file.size > 125000000) throw new Error('音乐资料文件不能超过 125MB');
            importPlan = L.previewImport(JSON.parse(await file.text()));
            modal('导入预览', `<p class="sp-muted">新增 ${importPlan.added} 首歌曲，合并 ${importPlan.duplicates} 首已有歌曲，${importPlan.playlists} 个歌单。<br>包含 ${importPlan.assets.length} 个本地音频文件。</p><button type="button" class="sp-primary music-full-button" data-music-action="import-data-confirm">合并到音乐库</button>`);
        },
        'import-data-confirm': async () => { if (!importPlan) return; await L.commitImport(importPlan); importPlan = null; nav('library'); toast('音乐资料已导入'); },
        'export-all': () => exportDialog(),
        'export-list': () => { if (L.data().playlists.some(p => p.id === ui.list)) exportDialog(ui.list); else exportDialog(); },
        'export-confirm': async el => {
            const pack = await L.exportData({ audio: !!$('#music-export-audio')?.checked, playlist: el.dataset.playlist });
            await OvoFileDownload.save(new Blob([JSON.stringify(pack)], { type: 'application/json' }), `OVO-music-${new Date().toISOString().slice(0, 10)}.json`); close();
        },
        'save-key': async el => { const id = el.dataset.provider; db.musicSecrets[id] = $(`#music-key-${id}`).value.trim(); await L.save(['musicSecrets']); toast('音乐服务 Key 已保存'); },
        'custom-provider': () => modal('添加兼容音乐服务', `<form id="music-custom-form"><label class="music-form-label">名称<input id="music-custom-name" class="sp-field" required maxlength="60"></label><label class="music-form-label">接口地址<input id="music-custom-url" class="sp-field" type="url" placeholder="https://" required></label><label class="music-form-label">兼容协议<select class="sp-field" id="music-custom-protocol"><option value="meting">Meting</option><option value="netease">网易云增强接口</option><option value="gd">GD Studio</option><option value="openmusic">OpenMusic</option></select></label><label class="music-form-label">曲库<select class="sp-field" id="music-custom-source"><option value="netease">网易云</option><option value="tencent">QQ 音乐</option><option value="kuwo">酷我</option><option value="kugou">酷狗</option></select></label><button type="submit" class="sp-primary music-full-button">保存服务</button></form>`)
    };
    function handleError(error) { if (error?.name !== 'AbortError') { console.error('[Music]', error); toast(error?.message || '音乐操作失败，请重试'); } }
    async function submit(event) {
        const form = event.target; if (!root.contains(form)) return; event.preventDefault();
        if (form.id === 'music-search-form') return search();
        if (form.id === 'music-spotify-settings-form') return saveSpotifySettings(form);
        if (form.id === 'music-spotify-import-form') return previewSpotifyPlaylist(form);
        if (form.id === 'music-source-form') return saveSearchSources(form);
        if (form.id === 'music-provider-form') return saveProviders(form);
        if (form.id === 'music-together-form') return replyTogether();
        if (form.id === 'music-playlist-form') {
            const name = $('#music-playlist-name').value.trim(); if (!name) throw new Error('请填写歌单名称');
            const p = L.data().playlists.find(p => p.id === form.dataset.id) || await L.create(name);
            p.name = C.text(name, 100); p.description = $('#music-playlist-description').value.slice(0, 1000); p.cover = C.mediaUrl($('#music-playlist-cover').value); await L.save(); nav('playlist', p.id);
        }
        if (form.id === 'music-link-form') {
            const input = $('#music-import-url').value;
            if (/(?:spotify:playlist:|https:\/\/(?:open\.spotify\.com|spotify\.link|spoti\.fi)\/)/i.test(input)) {
                spotifyImport();
                $('#music-spotify-playlist').value = input;
                return previewSpotifyPlaylist($('#music-spotify-import-form'));
            }
            const link = C.parseLink(input, $('#music-import-source').value, $('#music-import-kind').value);
            modal('正在读取', '<p class="sp-muted" role="status">正在读取歌曲资料…</p>');
            const result = await P.run(link.kind, link.id, link.platform);
            importOnline = result;
            modal(result.name || '导入预览', `<p class="sp-muted">共 ${result.tracks.length} 首歌曲</p>${result.tracks.slice(0, 8).map(t => `<div class="sp-person">${trackImage(t)}<span><strong>${e(t.name)}</strong><small>${e(t.artist)}</small></span></div>`).join('')}<button type="button" class="sp-primary music-full-button" data-music-action="import-online-confirm">导入为我的歌单</button>`);
        }
        if (form.id === 'music-custom-form') {
            const url = C.mediaUrl($('#music-custom-url').value, 'audio'); if (!url) throw new Error('请填写有效的 HTTP／HTTPS 接口地址');
            const p = { id: 'custom-' + L.uid(), name: $('#music-custom-name').value.trim().slice(0, 60), url, protocol: $('#music-custom-protocol').value, sources: [$('#music-custom-source').value] };
            db.musicSettings.custom.push(p);
            L.setProviders([p.id, ...db.musicSettings.providers]);
            L.setSearchSources([...p.sources, ...db.musicSettings.sources]);
            await L.save(['musicSettings']);
            refreshSearchSources();
            settings();
        }
    }
    function playSelectedTrack(key, queue) {
        floatingDismissed = false;
        return player.play(key, { queue });
    }
    async function findSharedTrack(song, artist, { sources = P.searchSources(), signal } = {}) {
        const nameKey = C.artistNameKey(song), artistKey = C.artistNameKey(artist);
        if (!nameKey || !artistKey) throw new Error('缺少歌名或歌手，无法查找歌曲');
        const matches = track => track.platform !== 'spotify' && C.artistNameKey(track.name) === nameKey &&
            [track.artist, ...(track.artists || []).map(item => item.name)].some(name => C.artistNameKey(name) === artistKey);
        const local = L.data().tracks.find(matches);
        if (local) return local;
        const results = await Promise.allSettled(sources.filter(source => source !== 'spotify')
            .map(source => P.run('search', song + ' ' + artist, source, { signal })));
        signal?.throwIfAborted();
        for (const result of results) {
            const candidate = result.status === 'fulfilled' && result.value.tracks?.find(matches);
            if (candidate) return candidate;
        }
        throw new Error('曲库里暂未找到这位歌手的同名歌曲，可稍后重试');
    }

    async function resolveSharedTrack({ key, song, artist }) {
        if (!C.playbackEnabled || !initialized) throw new Error('音乐功能暂时无法打开');
        const saved = key && L.find(key);
        if (saved) return saved;
        const found = await findSharedTrack(song, artist);
        return L.find(found.key) || L.remember([found])[0];
    }

    function openSharedTrack(track, characterId, messageId, join) {
        if (switchScreen('music-screen') === false) return;
        musicReturn = { characterId, messageId };
        ui.player = true;
        ui.lyrics = false;
        if (player.current()?.key !== track.key || player.state.status !== 'playing') {
            void playSelectedTrack(track.key, [track.key]).catch(handleError);
        }
        renderPlayer();
        if (join) startTogether(characterId, $('#music-player [data-music-action="together"]'));
    }
    function openQueuedTrack(key, queue) {
        close();
        ui.player = true;
        ui.lyrics = false;
        void playSelectedTrack(key, queue).catch(handleError);
        renderPlayer();
    }
    function click(event) {
        const b = event.target.closest('button'); if (!b || !(root.contains(b) || floating?.contains(b) || floatingLyrics?.contains(b))) return;
        if (b.dataset.musicPage) { nav(b.dataset.musicPage); return; }
        if (b.dataset.musicList) { nav('playlist', b.dataset.musicList); return; }
        if (b.dataset.musicKey) {
            const keys = ui.page === 'detail' ? detailPage.tracks.map(track => track.key) : ui.page === 'search' ? searchTracks().map(t => t.key) : ui.page === 'playlist' ? listInfo().keys : ui.page === 'home' ? [...new Set([...L.data().recent, ...popular.map(t => t.key)])] : [b.dataset.musicKey];
            openQueuedTrack(b.dataset.musicKey, keys);
            return;
        }
        if (b.dataset.homeFilter) { ui.filter = b.dataset.homeFilter; render(); return; }
        if (b.dataset.themeChoice) { db.musicSettings.theme = b.dataset.themeChoice; render(); settings(); void L.save(['musicSettings']).catch(handleError); return; }
        if (b.dataset.invite) { startTogether(b.dataset.invite); return; }
        if (b.dataset.lyricIndex !== undefined) { ui.follow = true; player.seek(Math.max(0, player.state.lyric[Number(b.dataset.lyricIndex)]?.time - player.state.lyricOffset)); return; }
        if (b.dataset.musicTimer) {
            const deadline = Date.now() + Number(b.dataset.musicTimer) * 60000; player.state.timer = deadline; player.state.endAfterSong = false;
            setTimeout(() => { if (player.state.timer === deadline) { player.state.timer = 0; player.pause(); } }, Number(b.dataset.musicTimer) * 60000); close(); toast(`将在 ${b.dataset.musicTimer} 分钟后停止播放`); return;
        }
        if (actions[b.dataset.musicAction]) Promise.resolve().then(() => actions[b.dataset.musicAction](b)).catch(handleError);
    }
    async function init() {
        if (!C.playbackEnabled || initialized) return;
        root = document.getElementById('music-screen'); if (!root) return;
        initialized = true; L.init({ resetPlayback: true }); player.init();
        root.querySelectorAll('[data-music-icon]').forEach(el => { el.innerHTML = icon(el.dataset.musicIcon); });
        floating = document.createElement('div'); floating.id = 'music-floating-player'; floating.className = 'music-floating-player'; floating.hidden = true; floating.setAttribute('aria-label', '音乐播放控制');
        floating.innerHTML = `<button type="button" data-music-action="floating-handle" aria-label="返回音乐"></button>
            <div id="music-floating-controls" class="music-floating-controls" role="group" aria-label="音乐操作" hidden>
                <button type="button" class="music-floating-control" data-music-action="play" aria-label="播放">${icon('play')}</button>
                <button type="button" class="music-floating-control" data-music-action="return" aria-label="进入音乐">${icon('music')}</button>
                <button type="button" class="music-floating-control" data-music-action="hide-float" aria-label="收起音乐控制">${icon('close')}</button>
            </div>`;
        floatingHandle = floating.firstElementChild;
        floatingControls = floatingHandle.nextElementSibling;
        document.body.append(floating); floating.addEventListener('click', click);
        document.addEventListener('click', event => {
            if (!floating.contains(event.target)) setFloatingControlsOpen(false, floatingControls.contains(document.activeElement));
        }, true);
        floating.addEventListener('keydown', event => {
            if (event.key !== 'Escape' || floating.dataset.style !== 'cd' || floatingControls.hidden) return;
            event.preventDefault();
            event.stopPropagation();
            setFloatingControlsOpen(false, true);
        });
        enableFloatingDrag();
        initFloatingLyrics();
        root.addEventListener('click', click); root.addEventListener('submit', event => { void submit(event).catch(handleError); });
        for (const host of [root, floating]) {
            host.addEventListener('load', refreshArtwork, true);
            host.addEventListener('error', refreshArtwork, true);
        }
        root.addEventListener('input', event => {
            const el = event.target;
            if (el.id === 'music-query') ui.query = el.value;
            if (el.id === 'music-together-question' && ui.together) ui.together.draft = el.value;
            if (el.id === 'music-seek') player.seek(el.value);
            if (el.id === 'music-volume') player.volume(el.value);
            if (el.id === 'music-lyric-color') applyLyricAppearance({ ...lyricPreferences(), color: el.value });
            if (el.id === 'music-list-query') { const q = el.value.toLowerCase(); $('#music-list-tracks').innerHTML = tracks(listInfo().keys).filter(t => (t.name + t.artist + t.album).toLowerCase().includes(q)).map(t => row(t)).join('') || empty('没有找到相关歌曲'); }
            if (el.id === 'music-spotify-playlist') clearSpotifyPreview();
            if (el.id === 'music-spotify-relay') $('#music-spotify-relay-consent').checked = false;
            if (el.id === 'music-library-query') { const q = el.value.trim().toLowerCase(); $('#music-library-results').innerHTML = q ? L.data().tracks.filter(t => (t.name + t.artist + t.album).toLowerCase().includes(q)).slice(0, 100).map(t => row(t)).join('') || empty('没有找到相关歌曲') : empty('输入关键词，搜索已保存的歌曲'); }
        });
        root.addEventListener('change', event => {
            const el = event.target, s = db.musicSettings;
            if (el.id === 'music-lyric-font-file') {
                const file = el.files[0];
                el.value = '';
                if (file) void importLyricFont(file);
                return;
            }
            if (el.id === 'music-lyric-font') {
                showLyricFontError('');
                if (el.value === 'import') {
                    el.value = lyricPreferences().font;
                    syncModalInert();
                    if (!changingLyricFont) $('#music-lyric-font-file').click();
                    return;
                }
            }
            const lyricField = el.id || el.name;
            if (Object.hasOwn(lyricStyleFields, lyricField)) {
                const value = el.type === 'checkbox' ? el.checked : el.value;
                void saveLyricPreferences({ [lyricStyleFields[lyricField]]: value }).catch(handleError);
                return;
            }
            if (el.name === 'provider' && el.form?.id === 'music-provider-form') {
                providerDraft = el.checked ? [...providerDraft, el.value] : providerDraft.filter(id => id !== el.value);
                updateProviderOrder(el.form);
                return;
            }
            if (el.name === 'source' && el.form?.id === 'music-source-form') {
                el.form.querySelector('[type="submit"]').disabled = !el.form.querySelector('input[name="source"]:checked');
                return;
            }
            if (el.id === 'music-quality') s.quality = Number(el.value);
            if (el.id === 'music-fallback') s.fallback = el.checked;
            if (el.id === 'music-voice') { s.pauseOnVoice = el.checked; if (!el.checked) player.interrupt('tts', false); }
            if (el.id === 'music-lyric-offset') {
                player.state.lyricOffset = Math.max(-30, Math.min(30, Number(el.value) || 0));
                s.lyricOffset = player.state.lyricOffset;
                progress();
            }
            if (['music-quality', 'music-fallback', 'music-voice', 'music-lyric-offset'].includes(el.id)) void L.save(['musicSettings']).catch(handleError);
        });
        root.addEventListener('wheel', event => { if (event.target.closest('#music-lyrics')) ui.follow = false; }, { passive: true });
        root.addEventListener('touchstart', event => { if (event.target.closest('#music-lyrics')) ui.follow = false; }, { passive: true });
        root.addEventListener('keydown', event => {
            if (karaokeColorPicker || lyricFontDialog) return;
            if (comments && event.target.matches('[data-music-action="comment-sort"]') && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
                const sort = event.key === 'Home' ? 'hot' : event.key === 'End' ? 'latest' : comments.sort === 'hot' ? 'latest' : 'hot';
                event.preventDefault();
                comments.overlay.querySelector(`#music-comment-tab-${sort}`).click();
            }
            if (event.key === 'Escape') {
                if (!$('#music-modal').hidden) { event.preventDefault(); event.stopPropagation(); dismiss(); }
                else if (ui.player) actions['close-player']();
                else if (detailPage) { event.preventDefault(); backFromDetail(); }
            }
            if (event.key === 'Tab' && !$('#music-modal').hidden) {
                const sheet = comments?.overlay.querySelector('.sp-sheet') || $('#music-provider-sheet') || $('#music-sheet');
                const nodes = [...sheet.querySelectorAll('button,input,select,textarea,a[href],summary,[tabindex="0"]')]
                    .filter(el => !el.disabled && el.tabIndex >= 0 && el.getClientRects().length);
                const first = nodes[0], last = nodes.at(-1); if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); } else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
            }
        });
        window.addEventListener('popstate', event => {
            commentHistoryPending = false;
            if (karaokeColorPicker) closeKaraokeColorPicker();
            if (comments && !event.state?.ovoMusicComments) closeComments();
        });
        window.addEventListener('ovo-music-change', () => {
            mini(); renderPlayer();
            const shared = $('.music-together-track');
            if (shared) {
                const display = togetherTrack();
                if (sharedTrackMarkup !== display) {
                    sharedTrackMarkup = display;
                    shared.innerHTML = display;
                    if ($('#music-pair-list') && character()) refreshPair(character());
                }
            }
            if (ui.page === 'playlist' && root.classList.contains('active') && !ui.player && $('#music-list-tracks')) { const q = $('#music-list-query')?.value || ''; $('#music-list-tracks').innerHTML = tracks(listInfo().keys).filter(t => (t.name + t.artist + t.album).toLowerCase().includes(q.toLowerCase())).map(t => row(t)).join(''); }
        });
        window.addEventListener('ovo-music-progress', progress);
        player.state.lyricOffset = Number(db.musicSettings.lyricOffset) || 0;
        const savedLyricFont = db.musicSettings.lyricFont;
        if (savedLyricFont) {
            changingLyricFont = true;
            try {
                const face = await loadLyricFont(savedLyricFont);
                useLyricFont(savedLyricFont.name, face);
            } catch {
                // 文件无法加载时仍要保留删除入口，显示继续使用内置字体。
                if (db.musicSettings.lyrics?.font === 'custom') db.musicSettings.lyrics.font = 'default';
            } finally {
                changingLyricFont = false;
                updateLyricFontOptions();
            }
        }
        render();
    }
    function onScreen(id) {
        if (!initialized) return;
        if (id === 'music-screen') { L.init(); player.syncLibrary(); render(); if (!popular.length && !homeLoading) void loadHome(); }
        else { musicReturn = null; ui.player = false; close(); mini(); }
    }
    window.MusicApp = { init, onScreen, render, ui, icon, search, loadHome, resolveSharedTrack, openSharedTrack };
})();
