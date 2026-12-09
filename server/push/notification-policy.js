/* Shared by the page, service worker and push server. */
(function (root) {
    'use strict';

    const artwork = {
        // The existing OVO app icon, also referenced by manifest.json and apple-touch-icon.
        "ovo": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAALQAAAC0AgMAAABAo+6hAAAAAXNSR0IArs4c6QAAAAxQTFRFTGlx////AAAA5N/fcYeliAAAAAF0Uk5TAEDm2GYAAAELSURBVGje7ZjBDcIwDEVTMUPnoUPEZYcuwRQdojAELMESzIAIrpO0aUmjHhHf/4CQ+nyx7G/HxqhUqn9RRaxG6SXdDdRITJBVeqRZ3SWoLyUUiO4E8hoTqnSCKp1WldJbdMimNXXehuDo1ICozdoQGN0uDGijvMDoVBKp9DdNpHTQ2bkH03affyPQJ/dk+xm2dl8sOswnpofCewmJbses+T9+OBUnNwrdSwDFHqvzzQZB17Ge5l8r54bsNgNCxyHNRuzekkS/0FxzLQdF+23Xf5Y35C0GI9IR7afzU1XIIATtLwvrw1NVeB3B0NP6cnB3U/ZvCJqSpf/IDfYK1Uaw9Eoxg/uEQatUP6kPcSihtIEgkCYAAAAASUVORK5CYII=",
        "wechat": "data:image/jpeg;base64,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",
        "qq": "data:image/jpeg;base64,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",
        "dingtalk": "data:image/jpeg;base64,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",
        "privacy": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAABdElEQVR42u2bPQ7CMAyFe7NehYFbMHRi4A7cgIEToJ6BgZVrMDCUpqKI0oQmqZ029qtkCSEi+r7Yzo/sosDj/2y2u7K1qrW6tWZlVr/freQQXq1Q8JRVVDPeZG5lrPhagPhPeGgWHwZBqHg/CEJiPj4nKBDfmaSljm6JVCR+7AVKYt+dC5S5/zgMhC9900uiQvHDPAAACf/0dL509ng2A+u/FwtgfziORLvM/FYUgOvt7i2+NzNGBIAY8akgsANwub2J9W83N59teYE7HNgBhApyAcsSgG1GfWbTBoFrdUgKIETEnLGrATAnlm1ekD2A1OMBACGAJLgMADN7c3Z//3aF1JsicgAhB55Yo4RADoBj5jnPB+QAuMVTJ0QAWBqA63ZIBQDKsdkBsK3rIZ4AAAgBAACA7AH8XopiIwQAAJA/APWnQfX3AepvhFAgkTEA9UVS6svkdBdKqi+VRbE0yuXRMIGWGTRNoW0OjZNonUXztMLnBTsq7vowhdsGAAAAAElFTkSuQmCC",
        "sample": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAABUklEQVR42u2buxGCQBCG6YxuzK2AAsxswQYMjEyowYAe7MDA4OQccQbR4ThuV7j9mPkTH6P/J/s4Z7couMKv7eZQtqpa1a3cwlS/vlspYbxaoOExVal+cbdylbHm6wzMv8PDsvlpEDI1HwYhk5iPzwkGzD+VU6lLVyINmR/eBUZi/3cuMHb7D8Mg89I3XhINmu/nAc0P3e/O7nS8uNvd9eQf889lDaBprgPjn/KvyRJAiHltCGoAppjXhKACwMf1VPOdpHOCCoBvCS9U/r2rBxBrvhMAAAAAkiBlkEaIVpjDEMfhXACY/0MEAFYB+BgPTYLSDZAqgJgeQKsiiAKY0wFqdYRiAFKal4QgAkDCvBQEEQBS5iWOx8kBzEl4/0iMACAESIKUQRohWmEOQxyHAcCQFGNyxgclzY/KMizNuDwLE6zMsDTF2hyLk6zOsjxt8HoANsklP54JyZgAAAAASUVORK5CYII="
    };

    const styles = { ovo: 'OVO 原生', wechat: '微信风', qq: 'QQ 风', dingtalk: '钉钉风', privacy: '隐私模式' };
    const contents = { hidden: '仅提示有新消息', name: '仅显示角色名', short: '显示短摘要', full: '显示完整回复' };
    const icons = { ovo: 'OVO 图标', avatar: '角色头像', preset: '预设图标', custom: '上传的图片', system: '系统默认' };
    const groups = { separate: '逐条显示', merge: '同一会话合并', latest: '同一会话仅保留最新' };
    const choice = (list, value, fallback) => typeof value === 'string' && Object.hasOwn(list, value) ? value : fallback;
    const validId = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
    const customId = value => typeof value === 'string' && /^[a-f0-9-]{36}$/.test(value) ? value : '';
    const time = value => typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
    const minutes = value => Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));
    const clean = (value, limit) => typeof value === 'string' ? Array.from(value.replace(/\s+/g, ' ').trim()).slice(0, limit).join('') : '';

    function preset(style) {
        return {
            style, content: style === 'privacy' ? 'hidden' : 'full',
            icon: ['wechat', 'qq', 'dingtalk'].includes(style) ? 'preset' : 'ovo',
            title: '', iconTheme: style, customIcon: '', group: 'merge', renotify: false, inChat: false
        };
    }

    function options(value = {}) {
        const style = choice(styles, value?.style, 'ovo');
        const base = preset(style);
        return {
            style, content: choice(contents, value?.content, base.content),
            icon: choice(icons, value?.icon, base.icon), iconTheme: choice(styles, value?.iconTheme, base.iconTheme),
            title: clean(value?.title, 60), customIcon: customId(value?.customIcon),
            group: choice(groups, value?.group, base.group),
            renotify: value?.renotify === true, inChat: value?.inChat === true
        };
    }

    function quietHours(value) {
        const mode = ['inherit', 'off', 'schedule', 'always'].includes(value?.mode) ? value.mode : 'off';
        return {
            mode,
            start: time(value?.start) ? value.start : '22:00',
            end: time(value?.end) ? value.end : '08:00'
        };
    }

    function timezone(value) {
        if (typeof value !== 'string' || value.length > 100) return 'UTC';
        try { return new Intl.DateTimeFormat('en', { timeZone: value }).resolvedOptions().timeZone; }
        catch (_) { return 'UTC'; }
    }

    function settings(value) {
        const overrides = Object.create(null);
        for (const [id, item] of Object.entries(value?.overrides || {}).slice(0, 500)) {
            if (!validId(id) || !item || typeof item !== 'object') continue;
            overrides[id] = { ...options(item), quiet: quietHours(item.quiet) };
        }
        return { global: options(value?.global), quiet: quietHours(value?.quiet), zone: timezone(value?.zone), overrides };
    }

    function resolve(config, id) {
        const override = validId(id) ? config.overrides[id] : null;
        const quiet = override && override.quiet.mode !== 'inherit' ? override.quiet : config.quiet;
        return { ...(override || config.global), quiet, zone: config.zone };
    }

    const clocks = new Map();
    function isQuiet({ quiet, zone }, at = Date.now()) {
        if (quiet?.mode === 'always') return true;
        if (quiet?.mode !== 'schedule') return false;
        const start = minutes(quiet.start);
        const end = minutes(quiet.end);
        if (start === end) return true;
        if (!clocks.has(zone)) {
            if (clocks.size >= 64) clocks.clear();
            clocks.set(zone, new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }));
        }
        const [hour, minute] = clocks.get(zone).format(at).split(':').map(Number);
        const current = hour * 60 + minute;
        return start < end ? current >= start && current < end : current >= start || current < end;
    }

    // 解析混合内容 (文本+HTML)
    function findClosingSquareBracket(text, start) {
        let depth = 0;
        for (let index = start; index < text.length; index++) {
            if (text[index] === '[') depth++;
            else if (text[index] === ']' && --depth === 0) return index;
        }
        return -1;
    }

    function splitReplyParts(responseData, readInteractiveBlock) {
        const results = [];
        let i = 0;

        while (i < responseData.length) {
            const nextTagStart = responseData.indexOf('<', i);
            const nextBracketStart = responseData.indexOf('[', i);

            let firstSpecialIndex = -1;
            if (nextTagStart !== -1 && nextBracketStart !== -1) {
                firstSpecialIndex = Math.min(nextTagStart, nextBracketStart);
            } else {
                firstSpecialIndex = Math.max(nextTagStart, nextBracketStart);
            }

            if (firstSpecialIndex === -1) {
                const text = responseData.substring(i).trim();
                if (text) results.push({ type: 'text', content: `[unknown的消息：${text}]` });
                break;
            }

            if (firstSpecialIndex > i) {
                const text = responseData.substring(i, firstSpecialIndex).trim();
                if (text) results.push({ type: 'text', content: `[unknown的消息：${text}]` });
            }

            i = firstSpecialIndex;

            if (responseData[i] === '<') {
                const interactiveBlock = readInteractiveBlock?.(responseData, i);
                if (interactiveBlock) {
                    results.push({ type: 'html', char: interactiveBlock.char, content: interactiveBlock.content });
                    i = interactiveBlock.end;
                    continue;
                }
                const tagMatch = responseData.substring(i).match(/^<([a-zA-Z0-9]+)/);
                if (tagMatch) {
                    const tagName = tagMatch[1];
                    let openCount = 0;
                    let searchIndex = i;
                    let blockEnd = -1;

                    while (searchIndex < responseData.length) {
                        const openTagPos = responseData.indexOf('<' + tagName, searchIndex);
                        const closeTagPos = responseData.indexOf('</' + tagName, searchIndex);

                        if (openTagPos !== -1 && (closeTagPos === -1 || openTagPos < closeTagPos)) {
                            openCount++;
                            searchIndex = openTagPos + 1;
                        } else if (closeTagPos !== -1) {
                            openCount--;
                            searchIndex = closeTagPos + 1;
                            if (openCount === 0) {
                                blockEnd = closeTagPos + `</${tagName}>`.length;
                                break;
                            }
                        } else {
                            break;
                        }
                    }

                    if (blockEnd !== -1) {
                        const htmlBlock = responseData.substring(i, blockEnd);
                        const charMatch = htmlBlock.match(/<[a-z][a-z0-9]*\s+char="([^"]*)"/i);
                        const char = charMatch ? charMatch[1] : null;
                        results.push({ type: 'html', char: char, content: htmlBlock });
                        i = blockEnd;
                        continue;
                    }
                }
            }

            if (responseData[i] === '[') {
                const endBracket = findClosingSquareBracket(responseData, i);

                if (endBracket !== -1) {
                    let text = responseData.substring(i, endBracket + 1);

                    // 兼容：过滤掉嵌套在消息中的表情包的 (画面:xxx) 后缀，避免后续渲染找不到匹配的表情包名称
                    const stickerRegex = /(\[(?:.*?的)?表情包[：:])(.+?)(\])/g;
                    text = text.replace(stickerRegex, (match, prefix, stickerName, suffix) => {
                        let cleanName = stickerName;
                        const suffixIndex1 = cleanName.indexOf('(画面:');
                        if (suffixIndex1 !== -1) cleanName = cleanName.substring(0, suffixIndex1).trim();
                        const suffixIndex2 = cleanName.indexOf('（画面:');
                        if (suffixIndex2 !== -1) cleanName = cleanName.substring(0, suffixIndex2).trim();
                        const suffixIndex3 = cleanName.indexOf('（画面：');
                        if (suffixIndex3 !== -1) cleanName = cleanName.substring(0, suffixIndex3).trim();
                        const suffixIndex4 = cleanName.indexOf('(画面：');
                        if (suffixIndex4 !== -1) cleanName = cleanName.substring(0, suffixIndex4).trim();
                        return prefix + cleanName + suffix;
                    });

                    results.push({ type: 'text', content: text });
                    i = endBracket + 1;
                    continue;
                }
            }

            const nextSpecial1 = responseData.indexOf('<', i + 1);
            const nextSpecial2 = responseData.indexOf('[', i + 1);
            let endOfText = -1;
            if (nextSpecial1 !== -1 && nextSpecial2 !== -1) {
                endOfText = Math.min(nextSpecial1, nextSpecial2);
            } else {
                endOfText = Math.max(nextSpecial1, nextSpecial2);
            }
            if (endOfText === -1) {
                endOfText = responseData.length;
            }
            const text = responseData.substring(i, endOfText).trim();
            if (text) results.push({ type: 'text', content: `[unknown的消息：${text}]` });
            i = endOfText;
        }
        return results;
    }

    function replyThinking(content, reasoningTags) {
        const [start, end] = reasoningTags || [];
        const custom = typeof start === 'string' && typeof end === 'string' && start && end && start !== end;
        const escape = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const tags = new RegExp(
            (custom ? escape(start) + '|' + escape(end) + '|' : '') +
            '<(/?)(thinking|think|analysis|reasoning)\\b[^>]*>', 'gi'
        );
        const visible = [];
        let cursor = 0;
        let open = '';
        let depth = 0;
        let malformed = false;
        for (const match of content.matchAll(tags)) {
            const token = match[0].toLowerCase();
            const customStart = custom && token === start.toLowerCase();
            const customEnd = custom && token === end.toLowerCase();
            const closing = customEnd || match[1] === '/';
            const kind = customStart || customEnd ? 'custom' : match[2]?.toLowerCase();
            if (open) {
                if (open !== kind) continue;
                depth += closing ? -1 : 1;
                if (!depth) {
                    open = '';
                    cursor = match.index + match[0].length;
                }
            } else if (closing) {
                // An orphan closing tag can follow a provider that omitted the opening tag.
                visible.length = 0;
                cursor = match.index + match[0].length;
                malformed = true;
            } else {
                visible.push(content.slice(cursor, match.index));
                open = kind;
                depth = 1;
            }
        }
        if (!open) visible.push(content.slice(cursor));
        return { text: visible.join(''), malformed: malformed || Boolean(open) };
    }

    function replyTexts(content, filterParts = parts => parts) {
        const parts = filterParts(splitReplyParts(content.slice(0, 16000)));
        return parts.map(({ type, content: part }) => {
            if (type === 'text') {
                const prefix = part.match(/^\[[^\[\]\n]+?(?:的消息|并回复)[：:]\s*/);
                if (prefix) return messageText(part.slice(prefix[0].length, -1));
                if (/^\[[^\]\n]+更新状态为[：:]/.test(part)) return '';
            }
            return messageText(part);
        }).filter(Boolean);
    }

    function messageText(content, reasoningTags) {
        if (typeof content !== 'string') return '';
        let text = content.slice(0, 16000);
        if (reasoningTags) {
            const [start, end] = reasoningTags;
            const escaped = value => value.replace(/[.*+?^\${}()|[\]\\]/g, '\\$&');
            if (start && end) text = text.replace(new RegExp(escaped(start) + '[\\s\\S]*?(?:' + escaped(end) + '|$)', 'g'), '');
        }
        return text
            .replace(/<(thinking|think|analysis|reasoning|summary)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, '')
            .replace(/<uwuxjc\b[^>]*>[\s\S]*?(?:<\/uwuxjc\s*>|$)/gi, '发来一个互动页面')
            .replace(/<poll-action\b[^>]*>([\s\S]*?)(?:<\/poll-action\s*>|$)/gi, (_, command) => {
                try { return JSON.parse(command)?.action === 'create' ? '发来一个投票' : ''; }
                catch (_) { return ''; }
            })
            .replace(/\[profile:[a-z]+="(?:[^"\\\r\n]|\\.)*"\]/gi, '')
            .replace(/\[poke\s*:[^\]\r\n]+\]/gi, '拍一拍')
            .replace(/\[OVO-PLACE:[1-9]\]|\{\{OVO-PLACE:[1-9]\}\}/gi, '')
            .replace(/\[OVO-SEARCH[：:]\s*\{[^\r\n]*?\}\]/gi, '')
            .replace(/\[收藏表情[：:][^\]\r\n]*\]/g, '')
            .replace(/\[发送收藏表情[：:][^\]\r\n]*\]/g, '发来一个表情包')
            .replace(/<(script|style)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, '')
            .replace(/\[(?:system|系统(?:情景)?通知|系统提示|avatar-action|phone-control|favorite|profile|moment|id|摘要)\s*[：:][^\n\]]*\]/gi, '')
            .replace(/\[\/?(?:incipere|respondere)\]/gi, '')
            .replace(/\[([^\]\n]*?)的消息[：:]\s*([^\]]+)\]/g, '$2')
            .replace(/\[[^\]\n]*(?:的表情包|的语音|照片\/视频|一张图片|的转账|的礼物|的位置)[：:][^\n\]]*\]/g, match => {
                if (match.includes('表情包')) return '发来一个表情包';
                if (match.includes('语音')) return '发来一条语音';
                if (match.includes('转账')) return '发来一笔转账';
                if (match.includes('礼物')) return '送来一份礼物';
                if (match.includes('位置')) return '分享了位置';
                if (match.includes('照片/视频')) return '发来照片或视频';
                return '发来一张图片';
            })
            .replace(/!\[[^\]]*\]\([^)\n]*\)/g, '发来一张图片')
            .replace(/<img\b[^>]*>/gi, '发来一张图片')
            .replace(/<\/?(?:message|reply|p|div|br|li|span|strong|em)\b[^>]*>/gi, ' ')
            .replace(/<[^>]+>/g, '')
            .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
            .trim().slice(0, 4600);
    }

    function snippet(text, limit) {
        const characters = Array.from(text);
        return characters.length > limit ? characters.slice(0, limit).join('') + '…' : text;
    }

    function build(input, rawOptions) {
        const value = options(rawOptions);
        const hidden = value.content === 'hidden';
        const sender = hidden ? '' : clean(input.sender, 70);
        const room = hidden ? '' : clean(input.room, 70);
        const name = [sender, room].find(Boolean) || 'OVO';
        const chat = validId(input.chat) && ['private', 'group'].includes(input.type) ? input.chat : '';
        const title = hidden ? 'OVO' : value.title || (value.style === 'dingtalk' && room ? room : name);
        const content = hidden ? '' : input.previewText ?? messageText(input.text, input.reasoningTags);
        const prefix = !hidden && sender && title !== sender ? sender + ' · ' : '';
        const summary = value.content === 'short' ? snippet(content.replace(/\s+/g, ' '), 110) : content;
        const body = prefix + (summary || '有新消息');
        const icon = hidden && value.icon === 'avatar' ? 'ovo' : value.icon;
        const avatarKey = icon === 'avatar' && validId(input.avatarKey) ? input.avatarKey : '';
        const id = validId(input.id) ? input.id : '';
        const appearance = {
            style: value.style, icon, ...(icon === 'preset' ? { iconTheme: value.iconTheme } : {}),
            ...(icon === 'custom' && value.customIcon ? { customIcon: value.customIcon } : {}),
            ...(avatarKey ? { avatarKey } : {}), group: value.group, renotify: value.renotify, id
        };
        const payload = { title, body, ...(chat ? { chat, type: input.type } : {}), appearance };
        if (input.test === true) appearance.test = true;

        // Leave space for Web Push encryption and for JSON metadata, including event IDs.
        const encode = new TextEncoder();
        if (encode.encode(JSON.stringify(payload)).length > 3650) {
            const chars = Array.from(body);
            let low = 0;
            let high = chars.length;
            while (low < high) {
                const middle = Math.ceil((low + high) / 2);
                payload.body = chars.slice(0, middle).join('') + '…';
                if (encode.encode(JSON.stringify(payload)).length <= 3650) low = middle;
                else high = middle - 1;
            }
            payload.body = chars.slice(0, low).join('') + '…';
        }
        return payload;
    }

    function countBody(body, count) {
        if (count <= 1) return body;
        return body === '有新消息' ? count + ' 条新消息' : count + ' 条新消息 · ' + body;
    }

    const testText = '这是 OVO 的示例回复。今晚见面时，可以一起看看新开的书店。';
    const testLong = ('新开的书店把旧书和新书摆在一起，最里面还有一个可以看窗外的座位。' +
        '如果时间来得及，逛完可以去旁边的咖啡馆。那里有手冲咖啡和刚烤好的栗子蛋糕，坐一会儿再回家也很好。\n').repeat(5).trim();

    function testPayload(draft) {
        return build({ sender: '示例角色', room: '示例会话', avatarKey: 'ovo-notification-sample',
            text: draft?.sample === 'long' ? testLong : testText, test: true, id: root.crypto.randomUUID() }, draft);
    }

    const iconCache = scope => 'ovo-notification-icons-' + encodeURIComponent(scope);
    const iconRequest = (scope, key) => new URL('__ovo_notification_icons__/' + key, scope).href;
    async function readIcon(scope, key) {
        try {
            const cache = await root.caches.open(iconCache(scope));
            const response = await cache.match(iconRequest(scope, key));
            return response ? await response.text() : '';
        } catch (_) { return ''; }
    }

    async function getIcon(appearance, scope) {
        if (appearance.icon === 'system') return '';
        if (appearance.icon === 'preset') return artwork[choice(styles, appearance.iconTheme, choice(styles, appearance.style, 'ovo'))];
        if (appearance.icon === 'avatar' && appearance.avatarKey === 'ovo-notification-sample') return artwork.sample;
        let key;
        if (appearance.icon === 'avatar' && validId(appearance.avatarKey)) key = 'avatar-' + appearance.avatarKey;
        if (appearance.icon === 'custom' && customId(appearance.customIcon)) key = 'custom-' + appearance.customIcon;
        return (key && await readIcon(scope, key)) || artwork.ovo;
    }

    root.OvoNotificationPolicy = Object.freeze({
        styles, contents, icons, groups, preset, options, settings, quietHours, resolve, isQuiet,
        build, messageText, findClosingSquareBracket, splitReplyParts, replyThinking, replyTexts, countBody, validId, customId, testText, testLong, testPayload, getIcon, iconCache, iconRequest
    });
})(globalThis);
