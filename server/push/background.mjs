
import { randomUUID, randomInt } from 'node:crypto';
import { Script } from 'node:vm';
import { validatedRequest } from './api-relay.mjs';
import { readReplyTools, runReplyTools } from './reply-tools.mjs';
import './notification-policy.js';

const notificationPolicy = globalThis.OvoNotificationPolicy;

const minute = 60_000;
const day = 24 * 60 * minute;
const validId = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
const shortText = (value, limit) => typeof value === 'string' ? value.trim().slice(0, limit) : '';
const defaultRecord = () => ({ jobs: [], events: [], automatic: [], followUps: [], reminderRules: [], acknowledged: [] });
const fileReplyMarker = /^[\t ]*<<<OVO_FILES>>>[\t ]*\r?$/m;

function replyFeatures(value) {
    const ids = list => Array.isArray(list) ? [...new Set(list.filter(validId))].slice(0, 2000) : [];
    const sticker = value.stickerRound;
    const stickerRound = sticker && (sticker.nodeId === '' || validId(sticker.nodeId))
        ? { nodeId: sticker.nodeId, candidates: ids(sticker.candidates), available: ids(sticker.available) } : null;
    const locationActor = shortText(value.locationActor, 120).replace(/[\[\]<>\u0000-\u001f]/g, ' ').trim();
    let reminderContext = null;
    if (value.reminderContext) {
        const zone = shortText(value.reminderContext.zone, 80) || 'UTC';
        try {
            new Intl.DateTimeFormat('en', { timeZone: zone });
            reminderContext = { zone, showMessage: value.reminderContext.showMessage !== false };
        } catch (_) {}
    }
    return {
        ...(value.allowChatFiles === true && { allowChatFiles: true }),
        ...(value.characterMonologue === true && { characterMonologue: true }),
        ...(stickerRound && { stickerRound }),
        ...(locationActor && { locationActor }),
        ...(reminderContext && { reminderContext }),
        ...(['chat', 'background', 'reminder', 'tools'].includes(value.requestScope) && { requestScope: value.requestScope }),
        ...(value.replyIdentity && { replyIdentity: Object.fromEntries(Object.entries(value.replyIdentity).slice(0, 20)
            .flatMap(([key, item]) => {
                if (!['nodeId', 'name', 'model', 'feature', 'source', 'fallback'].includes(key)) return [];
                return typeof item === 'boolean' ? [[key, item]] : typeof item === 'string' ? [[key, shortText(item, 160)]] : [];
            })) })
    };
}

function readAlternates(value, allowLocal) {
    if (!Array.isArray(value)) return [];
    return value.slice(0, 3).flatMap(entry => {
        try {
            return [{ request: validatedRequest(entry.request, allowLocal),
                identity: replyFeatures({ replyIdentity: entry.identity || { fallback: true } }).replyIdentity }];
        } catch (_) { return []; }
    });
}

function readQuiet(value) {
    return value ? { quiet: notificationPolicy.quietHours({ ...value, mode: 'schedule' }), zone: shortText(value.zone, 80) } : null;
}

function readFollowUp(value, allowLocal) {
    if (!value) return null;
    const { minimum, maximum, limit, probability } = value;
    if (![minimum, maximum].every(time => Number.isSafeInteger(time) && time >= 5 && time <= 10080) || minimum > maximum ||
        !Number.isSafeInteger(limit) || limit < 1 || limit > 3 || !Number.isFinite(probability) || probability < 0 || probability > 100) {
        throw Object.assign(new Error('追发设置无效'), { safeForClient: true });
    }
    return { minimum, maximum, limit, probability, quiet: readQuiet(value.quiet), ...replyFeatures(value), alternates: readAlternates(value.alternates, allowLocal),
        request: validatedRequest(value.request, allowLocal), trigger: shortText(value.trigger, 600) };
}

function withoutFollowUp(record, chat, running, key) {
    const tasks = record.jobs.filter(job => job.chat === chat && job.followUpIndex);
    for (const job of tasks) running.get(key + ':' + job.id)?.controller.abort();
    return { ...record, jobs: record.jobs.filter(job => !tasks.includes(job)),
        followUps: (record.followUps || []).filter(rule => rule.chat !== chat) };
}

function reminderTime(date, time, zone) {
    const base = Date.parse(date + 'T' + time + ':00Z');
    if (!Number.isFinite(base) || new Date(base).toISOString().slice(0, 10) !== date) return NaN;
    const format = new Intl.DateTimeFormat('sv-SE', { timeZone: zone, dateStyle: 'short', timeStyle: 'medium' });
    let due = base;
    for (let attempt = 0; attempt < 3; attempt++) {
        const seen = Date.parse(format.format(due).replace(' ', 'T') + 'Z');
        if (seen === base) break;
        due += base - seen;
    }
    return due;
}

function reminderItem(item, zone) {
    if (!validId(item?.id) || !/^\d{4}-\d{2}-\d{2}$/.test(item.date || '') || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(item.time || '')
        || !['toSelf', 'toUser', 'remindChar'].includes(item.type)) return null;
    const due = reminderTime(item.date, item.time, zone);
    const title = shortText(item.title, 250).replace(/[\[\]<>\u0000-\u001f]/g, ' ').trim();
    if (!Number.isFinite(due) || !title) return null;
    return { id: item.id, date: item.date, time: item.time, type: item.type, title, due,
        repeat: ['daily', 'weekly', 'monthly'].includes(item.repeat) ? item.repeat : 'none' };
}

function advanceReminder(item, zone) {
    if (item.repeat === 'none') return { ...item, done: true };
    const next = new Date(item.date + 'T00:00:00Z');
    if (item.repeat === 'monthly') next.setUTCMonth(next.getUTCMonth() + 1);
    else next.setUTCDate(next.getUTCDate() + (item.repeat === 'weekly' ? 7 : 1));
    const date = next.toISOString().slice(0, 10);
    return { ...item, date, due: reminderTime(date, item.time, zone) };
}

function publicLocations(input) {
    if (!Array.isArray(input)) return [];
    return input.slice(0, 9).flatMap(entry => {
        const place = entry?.place;
        if (place?.source !== 'role' || !Number.isInteger(entry.index) || entry.index < 1 || entry.index > 9
            || !Number.isFinite(place.lat) || Math.abs(place.lat) > 90 || !Number.isFinite(place.lng) || Math.abs(place.lng) > 180
            || !['wgs84', 'gcj02'].includes(place.coordinateSystem)) return [];
        const name = shortText(place.name, 120);
        if (!name) return [];
        return [{ index: entry.index, senderId: '', actor: shortText(entry.actor, 120), place: {
            source: 'role', name, address: shortText(place.address, 220), lat: place.lat, lng: place.lng,
            coordinateSystem: place.coordinateSystem, city: shortText(place.city, 80), country: shortText(place.country, 2),
            ...(place.reference === true ? { reference: true } : {})
        } }];
    });
}

// Status patterns are configured per chat. Bound matching time even for complex patterns.
const filterStatus = new Script(`{
    const [, source, flags = 'gs'] = pattern.match(/^\\/([^\\r\\n]*?)\\/([a-z]*)$/) || [null, pattern];
    const regex = new RegExp(source, flags ? (flags.includes('s') ? flags : flags + 's') : 'gs');
    if (typeof input === 'string') input.replace(regex, match => match ? ' ' : '');
    else input.filter(part => {
        regex.lastIndex = 0;
        return !regex.exec(part.content)?.[0];
    });
}`);

export function createBackgroundRuntime({ store, execute, notify, findLocation, now = Date.now, allowLocal = false, concurrency = 3, canProcessProfile = () => true }) {
    const running = new Map();
    const waitingTools = new Map();
    const viewing = new Map();
    let notifying = false;

    for (const [key, original] of store.entries()) {
        const { reminders, ...record } = original;
        if (reminders) store.set(key, record);
        if (!key.startsWith('@') || !Array.isArray(record.jobs) || !record.jobs.some(job => job.state === 'running')) continue;
        const failed = record.jobs.filter(job => job.state === 'running').map(job => ({
            id: job.id, chat: job.chat, error: '服务器重启打断了这次回复，请重新调用', timestamp: now(),
            ...(job.reminder && { reminder: job.reminder }), ...(job.followUpIndex && { managedFollowUp: true })
        }));
        store.set(key, { ...record, jobs: record.jobs.filter(job => job.state !== 'running'), events: [...record.events, ...failed] });
    }

    function request(route, method, body) {
        if (route === '/background/status' && method === 'GET') return [200, { background: true, jobs: true, notificationAppearance: true,
            automaticReplies: true, fileReplies: true, roleStickerReplies: true, locationReplies: Boolean(findLocation),
            followUpReplies: true, reminderSchedules: true, toolReplies: true }];
        if (method !== 'POST') return [404, { error: '接口不存在' }];
        if (route === '/background/register') {
            if (store.entries().length >= 100) return [409, { error: '后台设备数量已达上限' }];
            const profile = randomUUID();
            store.set('@' + profile, defaultRecord());
            return [201, { profile }];
        }
        if (!validId(body?.profile)) return [400, { error: '后台设备编号无效' }];
        const key = '@' + body.profile;
        const record = store.get(key);
        if (route === '/background/stop') {
            if (record) store.delete(key);
            viewing.delete(key);
            for (const [id, task] of running) if (task.profile === key) { task.controller.abort(); running.delete(id); }
            return [200, { stopped: true }];
        }
        if (!record) return [404, { error: '后台连接不存在' }];
        if (route === '/background/notification-settings') {
            if (body.config === null) {
                const { notificationSettings, ...rest } = record;
                store.set(key, rest);
            } else if (!body.config || typeof body.config !== 'object') {
                return [400, { error: '通知设置格式无效' }];
            } else {
                store.set(key, { ...record, notificationSettings: {
                    enabled: body.enabled === true, config: notificationPolicy.settings(body.config)
                } });
            }
            return [200, { saved: true }];
        }
        if (route === '/background/events') {
            if (record.notificationSettings?.enabled && validId(body.viewing)) {
                viewing.set(key, { chat: body.viewing, until: now() + 6500 });
            }
            const { events, jobs } = record;
            const replies = events.filter(event => !event.synced && (!event.allowChatFiles || body.fileReplies === true))
                .map(({ notice, noticeIndex, name, preview, deviceId, notification, pushAccepted, ...event }) => {
                    if (typeof pushAccepted !== 'boolean' && !notice) return event;
                    const pushHandled = pushAccepted === true || (Boolean(notice) && record.notificationSettings?.enabled !== false);
                    return { ...event, pushHandled };
                });
            return [200, { events: replies, waitingTools: [...waitingTools.values()].filter(tool => tool.key === key && !tool.claimed).map(tool => tool.public),
                pending: jobs.map(({ id, chat }) => ({ id, chat })) }];
        }
        if (route === '/background/tool-claim' || route === '/background/tool-result') {
            const call = waitingTools.get(body.id);
            if (!call || call.key !== key || !validId(body.claim)) return [200, { accepted: false }];
            if (route === '/background/tool-claim') {
                if (!call.claimed) call.claimed = body.claim;
                return [200, { accepted: call.claimed === body.claim }];
            }
            if (call.claimed !== body.claim) return [200, { accepted: false }];
            if (JSON.stringify(body.result ?? null).length > 160_000) return [400, { error: '工具回传内容过大' }];
            call.finish(body.result);
            return [200, { accepted: true }];
        }
        if (route === '/background/ack') {
            const ids = new Set(Array.isArray(body.ids) ? body.ids.slice(0, 40).filter(validId) : []);
            const known = record.events.filter(event => !event.synced && ids.has(event.id)).map(event => ({ id: event.id, timestamp: now() }));
            if (known.length) store.set(key, { ...record, events: record.events.flatMap(event => {
                if (!ids.has(event.id)) return [event];
                const config = record.notificationSettings?.config;
                if (config && body.viewing === event.chat && !notificationPolicy.resolve(config, event.chat).inChat) return [];
                return event.notice && (event.notification || record.notificationSettings)
                    ? [{ ...event, reasoning: '', synced: true }] : [];
            }),
                acknowledged: [...record.acknowledged, ...known].slice(-128) });
            return [200, { acknowledged: true }];
        }
        if (route === '/background/cancel') {
            if (validId(body.id) && record.jobs.some(job => job.id === body.id)) {
                const task = running.get(key + ':' + body.id);
                task?.controller.abort();
                store.set(key, { ...record, jobs: record.jobs.filter(job => job.id !== body.id),
                    acknowledged: [...record.acknowledged, { id: body.id, timestamp: now() }].slice(-128) });
            }
            return [200, { cancelled: true }];
        }
        if (route === '/background/chat-scope') {
            if (!Array.isArray(body.chats) || body.chats.length > 2000 || !body.chats.every(validId)) return [400, { error: '后台会话范围无效' }];
            if (body.allChats === true) {
                const { selectedChats, ...all } = record;
                store.set(key, all);
                return [200, { saved: true }];
            }
            const selected = new Set(body.chats);
            const removed = job => job.automatic && !selected.has(job.chat);
            for (const job of record.jobs.filter(removed)) running.get(key + ':' + job.id)?.controller.abort();
            const allowed = item => selected.has(item.chat);
            store.set(key, { ...record, selectedChats: body.chats, automatic: (record.automatic || []).filter(allowed),
                followUps: (record.followUps || []).filter(allowed), reminderRules: (record.reminderRules || []).filter(allowed),
                jobs: record.jobs.filter(job => !removed(job)), activity: Object.fromEntries(Object.entries(record.activity || {})
                    .filter(([chat]) => selected.has(chat))) });
            return [200, { saved: true }];
        }
        if (route === '/background/chat-activity') {
            if (!validId(body.chat)) return [400, { error: '会话编号无效' }];
            const activity = shortText(body.activity, 128);
            const previous = record.activity?.[body.chat];
            if (activity === previous?.id && (body.stop === true) === previous?.stop) return [200, { saved: true }];
            const current = withoutFollowUp(record, body.chat, running, key);
            store.set(key, { ...current, activity: { ...current.activity, [body.chat]: { id: activity, at: now(), stop: body.stop === true } } });
            return [200, { saved: true }];
        }
        if (route === '/background/follow-up') {
            if (!validId(body.chat) || !validId(body.id) || !Number.isFinite(body.due)) return [400, { error: '追发任务无效' }];
            const wasSent = [...record.jobs, ...record.events, ...record.acknowledged].some(item => item.id === body.id);
            if (wasSent || (record.followUps || []).some(item => item.chat === body.chat)) return [200, { saved: true }];
            let rule;
            try { rule = readFollowUp(body.rule, allowLocal); }
            catch (error) { return [400, { error: error.message }]; }
            if (!rule) return [400, { error: '追发设置无效' }];
            store.set(key, { ...record, followUps: [...(record.followUps || []), {
                ...rule, id: body.id, chat: body.chat, due: body.due, followUpIndex: 1,
                deviceId: /^[a-f0-9]{64}$/.test(body.deviceId || '') ? body.deviceId : '',
                notification: notificationDetails(body.notification)
            }] });
            return [200, { saved: true }];
        }
        if (route === '/background/reminder-schedules') {
            if (!validId(body.chat) || !Array.isArray(body.items) || body.items.length > 100) return [400, { error: '提醒计划无效' }];
            const prior = (record.reminderRules || []).find(rule => rule.chat === body.chat);
            const rules = (record.reminderRules || []).filter(rule => rule.chat !== body.chat);
            const zone = shortText(body.zone, 80) || 'UTC';
            let items, upstream;
            try {
                new Intl.DateTimeFormat('en', { timeZone: zone });
                items = body.items.map(item => reminderItem(item, zone));
                if (items.some(item => item === null) || new Set(items.map(item => item.id)).size !== items.length) throw new Error('提醒的日期、时间或编号无效');
                upstream = body.request ? validatedRequest(body.request, allowLocal) : null;
            } catch (error) { return [400, { error: error.message }]; }
            items = items.map(item => {
                const previous = prior?.zone === zone && prior.items.find(entry => entry.id === item.id);
                return previous && previous.time === item.time && previous.title === item.title && previous.type === item.type
                    && previous.repeat === item.repeat && (previous.inputDate === item.date || previous.date === item.date)
                    ? { ...previous, inputDate: item.date } : { ...item, inputDate: item.date };
            });
            if (body.enabled !== false) for (const item of prior?.items || []) {
                if (!item.createdByJob || !record.events.some(event => event.id === item.createdByJob && !event.synced)
                    || items.some(saved => saved.id === item.id)) continue;
                items.push(item);
            }
            if (items.length || upstream) rules.push({ chat: body.chat, zone, items, request: upstream, alternates: readAlternates(body.alternates, allowLocal),
                showMessage: body.showMessage !== false, ...replyFeatures(body), notification: notificationDetails(body.notification),
                deviceId: /^[a-f0-9]{64}$/.test(body.deviceId || '') ? body.deviceId : '' });
            store.set(key, { ...record, reminderRules: rules });
            return [200, { saved: true }];
        }
        if (route === '/background/automatic-replies') {
            if (!validId(body.chat)) return [400, { error: '会话编号无效' }];
            const rules = record.automatic || [];
            const previous = rules.find(rule => rule.chat === body.chat);
            const others = rules.filter(rule => rule.chat !== body.chat);
            if (body.enabled === false) {
                if (previous) {
                    const jobs = record.jobs.filter(job => job.chat === body.chat && job.automatic);
                    for (const job of jobs) running.get(key + ':' + job.id)?.controller.abort();
                    store.set(key, { ...record, automatic: others, jobs: record.jobs.filter(job => !jobs.includes(job)) });
                }
                return [200, { saved: true, enabled: false }];
            }
            const { minimum, maximum, revision } = body;
            if (others.length >= 25) return [409, { error: '已开启的自动消息会话过多' }];
            if (![minimum, maximum].every(value => Number.isSafeInteger(value) && value >= 1 && value <= 43200) || minimum > maximum || !validId(revision)) {
                return [400, { error: '自动发送间隔无效，请检查时间设置' }];
            }
            let request;
            try { request = validatedRequest(body.request, allowLocal); }
            catch (error) { return [400, { error: error.message }]; }
            const anchor = Math.min(Number(body.anchor) || previous?.anchor || now(), now());
            const sameActivity = previous?.anchor === anchor && previous.minimum === minimum && previous.maximum === maximum;
            const due = sameActivity ? previous.due : anchor + randomInt(minimum, maximum + 1) * minute;
            const automatic = [...others, { chat: body.chat, revision, anchor, due, minimum, maximum, request, ...replyFeatures(body), alternates: readAlternates(body.alternates, allowLocal),
                deviceId: /^[a-f0-9]{64}$/.test(body.deviceId || '') ? body.deviceId : '',
                trigger: shortText(body.trigger, 600), notification: notificationDetails(body.notification),
                quiet: readQuiet(body.quiet) }];
            store.set(key, { ...record, automatic });
            return [200, { saved: true, enabled: true, due }];
        }
        if (route !== '/background/jobs') return [404, { error: '接口不存在' }];
        if (!validId(body.id) || !validId(body.chat)) return [400, { error: '回复任务编号无效' }];
        if ([...record.jobs, ...record.events, ...record.acknowledged].some(item => item.id === body.id)) return [200, { accepted: body.id }];
        if (record.jobs.some(job => job.chat === body.chat && !job.followUpIndex)) return [409, { error: '这个会话已有一条服务器回复在处理' }];
        if (record.jobs.length >= 4 || record.events.length >= 24) return [409, { error: '待处理回复过多，请先同步已有消息' }];
        let upstream, followUp;
        try { upstream = validatedRequest(body.request, allowLocal); followUp = readFollowUp(body.followUp, allowLocal); }
        catch (error) { return [400, { error: error.message }]; }
        const job = { id: body.id, chat: body.chat, state: 'queued', timestamp: now(), request: upstream,
            ...replyFeatures(body),
            deviceId: /^[a-f0-9]{64}$/.test(body.deviceId || '') ? body.deviceId : '',
            preview: body.preview === true, name: body.preview === true ? shortText(body.name, 100) : '',
            notification: notificationDetails(body.notification), followUp,
            alternates: readAlternates(body.alternates, allowLocal),
            backgroundTools: readReplyTools(body.backgroundTools, allowLocal) };
        const locations = publicLocations(body.locationCandidates);
        if (locations.length) job.locationCandidates = locations;
        const current = withoutFollowUp(record, body.chat, running, key);
        store.set(key, { ...current, jobs: [...current.jobs, job],
            activity: { ...current.activity, [body.chat]: { id: shortText(body.activity, 128), at: job.timestamp, stop: !followUp } } });
        return [201, { accepted: job.id }];
    }

    function notificationDetails(input) {
        if (!input || typeof input !== 'object') return undefined;
        const tags = input.reasoningTags;
        const statusPattern = input.statusPattern;
        return { sender: shortText(input.sender, 70),
            reasoningTags: Array.isArray(tags) && tags.length === 2 && tags.every(tag => typeof tag === 'string' && tag.length <= 120) ? tags : null,
            ...(typeof statusPattern === 'string' ? { statusPattern: statusPattern.length <= 16000 ? statusPattern : null } : {}) };
    }

    function carryReply(rule, reply) {
        const text = notificationPolicy.messageText(reply, rule.notification?.reasoningTags);
        if (!rule.trigger || !text) return rule.request;
        const body = { ...rule.request.body };
        const key = ['contents', 'messages', 'input'].find(name => Array.isArray(body[name]));
        if (!key) return rule.request;
        const turns = body[key];
        const index = turns.findLastIndex(turn => turn.content === rule.trigger ||
            (turn.parts || (Array.isArray(turn.content) ? turn.content : [])).some(part => part.text === rule.trigger));
        if (index < 0) return rule.request;
        const assistant = key === 'contents' ? { role: 'model', parts: [{ text }] }
            : key === 'input' ? { role: 'assistant', content: [{ type: 'output_text', text }] } : { role: 'assistant', content: text };
        const first = ['system', 'developer'].includes(turns[0]?.role) ? turns.slice(0, 1) : [];
        body[key] = [...first, ...[...turns.slice(first.length, index), turns[index], assistant, ...turns.slice(index)].slice(-39)];
        const request = { ...rule.request, body };
        try { return validatedRequest(request, allowLocal); } catch (_) { return rule.request; }
    }

    function afterFollowUp(job, event, record, current) {
        const active = (record.followUps || []).filter(rule => rule.chat !== job.chat);
        if (record.selectedChats && !record.selectedChats.includes(job.chat)) return active;
        const activity = record.activity?.[job.chat];
        if (activity?.stop || (activity?.at || 0) > job.timestamp) return record.followUps || [];
        if (event.error && job.followUpIndex && (job.failures || 0) < 3) {
            const { state, timestamp, ...retry } = job;
            return [...active, { ...retry, id: randomUUID(), failures: (job.failures || 0) + 1,
                due: current + [1, 3, 15][job.failures || 0] * minute }];
        }
        const rule = job.followUp;
        const index = job.followUpIndex || 0;
        if (!rule || event.error || index >= rule.limit || !notificationPolicy.messageText(event.content, job.notification?.reasoningTags) ||
            randomInt(10_000) >= rule.probability * 100 / (2 ** index)) return active;
        const request = carryReply(rule, event.content.split(fileReplyMarker, 1)[0]);
        return [...active, { ...rule, ...replyFeatures(rule), request, followUp: { ...rule, request }, id: randomUUID(),
            chat: job.chat, deviceId: job.deviceId, notification: job.notification, followUpIndex: index + 1,
            due: current + randomInt(rule.minimum, rule.maximum + 1) * minute }];
    }

    async function resolveLocation(content, job, signal) {
        if (!job.locationActor || !findLocation) return undefined;
        const { text } = notificationPolicy.replyThinking(content.split(fileReplyMarker, 1)[0], job.notification?.reasoningTags);
        for (const part of notificationPolicy.splitReplyParts(text)) {
            const match = part.type === 'text' && /^\[OVO-SEARCH[：:]\s*(\{[\s\S]*\})\]$/i.exec(part.content.trim());
            if (!match) continue;
            let query;
            try { query = JSON.parse(match[1]); } catch (_) { continue; }
            if (shortText(query?.actor, 120).replace(/[\[\]<>\u0000-\u001f]/g, ' ').trim() !== job.locationActor) continue;
            try { return { actor: job.locationActor, ...await findLocation(query, signal) }; }
            catch (_) { return { actor: job.locationActor, state: 'failed' }; }
        }
    }

    function collectReminderActions(event, job, latest, at) {
        const rules = latest.reminderRules || [];
        if (!job.reminderContext || !event.content || latest.selectedChats && !latest.selectedChats.includes(job.chat)) return rules;
        const { zone, showMessage } = job.reminderContext;
        const rule = rules.find(entry => entry.chat === job.chat);
        const items = [...(rule?.items || [])];
        const [dialogue] = event.content.split(fileReplyMarker, 1);
        const parts = notificationPolicy.splitReplyParts(notificationPolicy.replyThinking(dialogue, job.notification?.reasoningTags).text);
        const today = new Intl.DateTimeFormat('sv-SE', { timeZone: zone, dateStyle: 'short' }).format(at);
        const created = [];
        for (const part of parts) {
            if (part.type !== 'text' || items.length >= 100) continue;
            const command = /^\[创建(提醒|待办)[：:]\s*(.*?)\|([^\]]+)\]$/.exec(part.content.trim());
            if (!command) continue;
            const [, kind, when, title] = command;
            const timing = /^(?:(今天|明天|后天|\d{4}-\d{2}-\d{2})\s*)?(\d{1,2}:\d{2})$/.exec(when.trim());
            if (!timing) continue;
            const [, dayText, time] = timing;
            const relative = new Date(today + 'T00:00:00Z');
            if (dayText === '明天' || dayText === '后天') relative.setUTCDate(relative.getUTCDate() + (dayText === '明天' ? 1 : 2));
            const date = /^\d/.test(dayText || '') ? dayText : relative.toISOString().slice(0, 10);
            const item = reminderItem({ id: 'rem_' + job.id + '_' + created.length, title, date,
                time: time.padStart(5, '0'), type: kind === '提醒' ? 'toUser' : 'toSelf', repeat: 'none' }, zone);
            if (!item) continue;
            items.push({ ...item, inputDate: item.date, createdByJob: job.id });
            created.push({ id: item.id, title: item.title, date: item.date, time: item.time, type: item.type, showMessage,
                command: part.content.trim() });
        }
        if (!created.length) return rules;
        event.createdReminders = created;
        return [...rules.filter(entry => entry.chat !== job.chat), {
            chat: job.chat, zone, showMessage, deviceId: job.deviceId, notification: job.notification,
            ...rule, items
        }];
    }

    function browserTool(key, job, tool, args, sourceMessageId, signal) {
        const id = randomUUID();
        return new Promise((resolve, reject) => {
            const cleanup = () => {
                clearTimeout(expiry);
                signal.removeEventListener('abort', abort);
                waitingTools.delete(id);
            };
            const finish = result => { cleanup(); resolve(result); };
            const abort = () => {
                cleanup();
                reject(signal.reason);
            };
            const expiry = setTimeout(() => finish({ ok: false, error: '等待网页处理外部工具超时。' }), 25 * minute);
            expiry.unref();
            waitingTools.set(id, { key, finish, public: { id, job: job.id, chat: job.chat,
                toolName: tool.toolName, title: tool.title, connectionId: tool.connectionId, actorId: tool.actorId, args, sourceMessageId } });
            signal.addEventListener('abort', abort, { once: true });
            if (signal.aborted) { abort(); return; }
            const appearance = store.get(key)?.notificationSettings;
            const options = appearance && notificationPolicy.resolve(appearance.config, job.chat);
            if (job.deviceId && (!appearance || appearance.enabled && !notificationPolicy.isQuiet(options, now()))) {
                const sender = job.notification?.sender || '';
                const payload = notificationPolicy.build({ sender, room: sender, previewText: '打开原聊天处理外部工具请求',
                    id: 'ovo_bg_tool_' + id, chat: job.chat, type: 'private', avatarKey: job.chat }, options || {});
                void Promise.resolve().then(() => notify(job.deviceId, payload, key.slice(1))).catch(() => {});
            }
        });
    }

    function replyErrorMessage(error) {
        if (error.safeForClient) return error.message;
        if (error.name === 'TimeoutError' || error.code === 'ETIMEDOUT') return '连接模型服务超时，请稍后重试。';
        if (error.name === 'AbortError' || error.code === 'ABORT_ERR') return '回复请求已中止，如需继续请重新发起。';
        if (['ENOTFOUND', 'EAI_AGAIN'].includes(error.code)) return '找不到模型服务的地址，请检查服务地址和网络。';
        if (['ECONNRESET', 'ECONNREFUSED', 'EPIPE', 'ENETUNREACH', 'EHOSTUNREACH', 'ERR_STREAM_PREMATURE_CLOSE'].includes(error.code)) {
            return '服务器与模型服务的网络连接失败或中断，请检查服务是否可用，稍后重试。';
        }
        return '服务器未能完成回复，请查看原始报错。';
    }

    async function runJob(key, job) {
        const id = key + ':' + job.id;
        const controller = new AbortController();
        const record = store.get(key);
        if (!record || !record.jobs.some(item => item.id === job.id)) return;
        store.set(key, { ...record, jobs: record.jobs.map(item => item.id === job.id ? { ...item, state: 'running' } : item) });
        running.set(id, { profile: key, controller });
        try {
            const event = { id: job.id, chat: job.chat, startedAt: job.timestamp, pushAccepted: false, ...(job.automatic ? { automatic: true } : {}),
                ...replyFeatures(job), ...(job.followUp || job.followUpIndex ? { managedFollowUp: true } : {}),
                ...(job.followUpIndex && { followUpIndex: job.followUpIndex }) };
            if (job.reminder) event.reminder = job.reminder;
            let requestUsed = job.request;
            try {
                if (now() - job.timestamp > 30 * minute) throw Object.assign(new Error('回复任务排队超时，请重新调用'), { safeForClient: true });
                const reply = job.backgroundTools ? await runReplyTools({
                    request: job.request, config: job.backgroundTools, signal: controller.signal, allowLocal,
                    allowChatFiles: event.allowChatFiles === true, execute, canContinue: () => canProcessProfile(key.slice(1)),
                    waitForBrowser: (tool, args, sourceMessageId) => browserTool(key, job, tool, args, sourceMessageId, controller.signal)
                }) : job.request ? await runWithFallback(job, event, key, controller.signal, request => { requestUsed = request; }) : { content: '' };
                if (controller.signal.aborted) return;
                event.content = reply.content;
                event.reasoning = reply.reasoning || '';
                if (reply.usage) {
                    event.usage = reply.usage;
                    event.requestModel = shortText(requestUsed.body.model, 160);
                    event.requestProvider = requestUsed.provider;
                }
                if (reply.activity?.length) event.toolActivity = reply.activity;
                const location = await resolveLocation(event.content, job, controller.signal);
                if (location) event.location = location;
                if (job.locationCandidates) event.locationCandidates = job.locationCandidates;
                if (job.deviceId) Object.assign(event, { notice: now(), name: job.name, preview: job.preview, deviceId: job.deviceId,
                    ...(job.notification ? { notification: job.notification } : {}) });
            } catch (error) {
                // A cancelled or superseded job must not produce a failure dialog.
                if (controller.signal.aborted) return;
                if (job.reminder && job.deviceId) Object.assign(event, { notice: now(), deviceId: job.deviceId, notification: job.notification });
                event.error = replyErrorMessage(error);
                let raw = String(error.raw || [error.code, error.message].filter(Boolean).join(' '));
                for (const [name, value] of Object.entries(requestUsed?.headers || {})) {
                    if (!/auth|key|token/i.test(name) || !value) continue;
                    const secret = value.replace(/^Bearer /i, '');
                    if (secret) raw = raw.replaceAll(secret, '[已隐藏]');
                }
                event.rawError = raw.replace(/([?&](?:key|token|api_key)=)[^&\s]+/gi, '$1[已隐藏]').slice(0, 1200);
            }
            if (controller.signal.aborted) return;
            const latest = store.get(key);
            if (!latest?.jobs.some(item => item.id === job.id)) return;
            const current = now();
            const reminderRules = collectReminderActions(event, job, latest, current);
            const automatic = (latest.automatic || []).map(rule => {
                if (rule.chat !== job.chat || (job.automatic && rule.revision !== job.revision)) return rule;
                if (event.error) return job.automatic ? { ...rule, due: current + Math.max(rule.minimum, 5) * minute } : rule;
                const reply = event.allowChatFiles ? event.content.split(fileReplyMarker, 1)[0] : event.content;
                return { ...rule, due: current + randomInt(rule.minimum, rule.maximum + 1) * minute, request: carryReply(rule, reply) };
            });
            const followUps = job.followUp || job.followUpIndex ? afterFollowUp(job, event, latest, current) : latest.followUps;
            store.set(key, { ...latest, automatic, followUps, reminderRules, jobs: latest.jobs.filter(item => item.id !== job.id),
                events: [...latest.events, { ...event, timestamp: current }] });
        } finally { running.delete(id); }
    }

    async function runWithFallback(job, event, key, signal, used) {
        const options = { allowChatFiles: event.allowChatFiles === true };
        try { return await execute(job.request, signal, options); }
        catch (first) {
            for (const candidate of job.alternates || []) {
                signal.throwIfAborted();
                if (!canProcessProfile(key.slice(1))) break;
                used(candidate.request);
                try {
                    const reply = await execute(candidate.request, signal, options);
                    event.replyIdentity = candidate.identity;
                    return reply;
                } catch (_) {}
            }
            signal.throwIfAborted();
            used(job.request);
            throw first;
        }
    }

    async function sendDue() {
        if (notifying) return;
        notifying = true;
        try {
            const current = now();
            for (const [key, record] of store.entries()) {
                if (!canProcessProfile(key.slice(1))) continue;
                const seen = viewing.get(key);
                if (seen && seen.until <= current) viewing.delete(key);
                const config = record.notificationSettings?.config;
                const waiting = new Set();
                const event = record.events.find(item => {
                    if (!item.notice || waiting.has(item.chat)) return false;
                    waiting.add(item.chat);
                    return item.notice <= current && !(config && seen?.until > current && item.chat === seen.chat
                        && current - item.timestamp < 4200 && !notificationPolicy.resolve(config, item.chat).inChat);
                });
                if (!event) continue;
                await deliverReply(key, event, current);
            }
        } finally { notifying = false; }
    }

    function replyPreviews(event) {
        const reminder = event.reminder && event.reminder.type !== 'remindChar' ? ['提醒到期：' + event.reminder.title] : [];
        const pattern = event.notification?.statusPattern;
        if (pattern === null) return reminder;
        const filter = input => filterStatus.runInNewContext({ input, pattern }, { timeout: 50 });
        try {
            const content = event.content || '';
            const fileMarker = event.allowChatFiles && fileReplyMarker.exec(content);
            const visible = fileMarker ? content.slice(0, fileMarker.index) : content;
            let { text: dialogue } = notificationPolicy.replyThinking(visible, event.notification?.reasoningTags);
            for (const created of event.createdReminders || []) dialogue = dialogue.replace(created.command, '已添加' + (created.type === 'toSelf' ? '待办' : '提醒'));
            const locations = new Map(event.locationCandidates?.map(entry => [entry.index, entry.place.name]));
            const text = dialogue.replace(/\{\{OVO-PLACE:([1-9])\}\}/gi, (_, index) => locations.get(Number(index)) || '');
            const previews = pattern ? notificationPolicy.replyTexts(filter(text), filter) : notificationPolicy.replyTexts(text);
            if (event.location?.state === 'success') previews.push(event.location.place.name);
            return [...reminder, ...(previews.length || !fileMarker ? previews : ['发来文件'])];
        } catch {
            // If the status pattern cannot be applied, keep the original reply for chat sync.
            return reminder;
        }
    }

    async function deliverReply(key, event, current) {
        const eventId = 'ovo_bg_' + event.id;
        let index = event.noticeIndex || 0;
        let result = 'skipped';
        const previews = replyPreviews(event);
        for (; index < previews.length; index++) {
            const record = store.get(key);
            if (!record?.events.some(item => item.id === event.id && item.notice)) return;
            const appearance = record.notificationSettings;
            const options = appearance ? notificationPolicy.resolve(appearance.config, event.chat)
                : { content: event.preview ? 'full' : 'hidden', group: 'separate' };
            if (appearance && (!appearance.enabled || notificationPolicy.isQuiet(options, now()))) break;
            const sender = event.notification?.sender || event.name;
            const payload = notificationPolicy.build({ sender, room: sender, previewText: previews[index],
                id: eventId + '_' + index, chat: event.chat, type: 'private', avatarKey: event.chat }, options);
            try { result = await notify(event.deviceId, { ...payload, eventId }, key.slice(1)); }
            catch { result = 'failed'; }
            if (result !== 'accepted') break;
            updateNotice(key, event.id, item => ({ ...item, noticeIndex: index + 1, pushAccepted: true }));
        }
        updateNotice(key, event.id, item => {
            if (result === 'failed' && current - item.timestamp < 60 * minute) return { ...item, notice: now() + minute };
            if (item.synced) return null;
            const { notification, name, preview, deviceId, noticeIndex, ...reply } = item;
            return { ...reply, notice: 0 };
        });
    }

    function updateNotice(key, id, update) {
        const record = store.get(key);
        if (!record?.events.some(item => item.id === id && item.notice)) return;
        store.set(key, { ...record, events: record.events.flatMap(item =>
            item.id === id ? [update(item)].filter(Boolean) : [item]
        ) });
    }

    async function tick() {
        const work = [];
        const current = now();
        for (const [key, stored] of store.entries()) {
            const followUps = (stored.followUps || []).filter(item => current - item.due <= day);
            const record = followUps.length === (stored.followUps || []).length ? stored : { ...stored, followUps };
            const events = record.events.filter(event => current - event.timestamp < 3 * day);
            if (record !== stored || events.length !== record.events.length) store.set(key, { ...record, events });
            if (!canProcessProfile(key.slice(1))) continue;
            if (running.size - waitingTools.size >= concurrency) continue;
            const queued = record.jobs.find(job => job.state === 'queued');
            if (queued) { work.push(runJob(key, queued)); continue; }
            if (record.jobs.some(job => job.state === 'running')) continue;
            const scheduledReminder = (record.reminderRules || []).find(rule => rule.items.some(item => !item.done && item.due <= current));
            if (scheduledReminder && events.length < 24) {
                const item = scheduledReminder.items.find(entry => !entry.done && entry.due <= current);
                const next = advanceReminder(item, scheduledReminder.zone);
                const canReply = scheduledReminder.request && item.type !== 'toSelf';
                const fillReminder = request => ({ ...request,
                    body: JSON.parse(JSON.stringify(request.body).replaceAll('{{OVO_DUE_REMINDER}}', JSON.stringify(item.title).slice(1, -1))) });
                const reminderRequest = canReply ? fillReminder(scheduledReminder.request) : null;
                const job = { id: randomUUID(), chat: scheduledReminder.chat, automatic: true, state: 'queued', timestamp: current,
                    request: reminderRequest, deviceId: scheduledReminder.deviceId, notification: scheduledReminder.notification,
                    alternates: canReply ? scheduledReminder.alternates?.map(candidate => ({ ...candidate, request: fillReminder(candidate.request) })) : [],
                    ...replyFeatures(scheduledReminder), reminder: { id: item.id, date: item.date, type: item.type, title: item.title,
                        time: item.time, showMessage: scheduledReminder.showMessage, nextDate: next.done ? null : next.date } };
                const reminderRules = record.reminderRules.map(rule => rule === scheduledReminder
                    ? { ...rule, items: rule.items.map(entry => entry === item ? next : entry) } : rule);
                store.set(key, { ...record, reminderRules, events, jobs: [...record.jobs, job] });
                work.push(runJob(key, job));
                continue;
            }
            const followUp = (record.followUps || []).find(item => item.due <= current && current - item.due <= day &&
                (!item.quiet || !notificationPolicy.isQuiet(item.quiet, current)));
            const rule = (!followUp && (record.automatic || []).filter(item => item.due <= current &&
                !(record.followUps || []).some(waiting => waiting.chat === item.chat && current - waiting.due <= day) &&
                (!item.quiet || !notificationPolicy.isQuiet(item.quiet, current))).sort((a, b) => a.due - b.due)[0]) || followUp;
            if (!rule || events.length >= 24) continue;
            const job = { id: rule.id || randomUUID(), chat: rule.chat, automatic: true, revision: rule.revision, state: 'queued',
                timestamp: current, request: rule.request, deviceId: rule.deviceId, notification: rule.notification, ...replyFeatures(rule),
                alternates: rule.alternates,
                ...(followUp && { followUp: followUp.followUp || followUp, followUpIndex: followUp.followUpIndex, failures: followUp.failures }) };
            store.set(key, { ...record, events, jobs: [...record.jobs, job],
                followUps: followUp ? record.followUps.filter(item => item !== followUp) : record.followUps });
            work.push(runJob(key, job));
        }
        await Promise.all([...work, sendDue()]);
    }

    const hasAutomation = profile => {
        const record = store.get('@' + profile);
        return Boolean(record?.automatic?.length || record?.followUps?.length || record?.reminderRules?.some(rule => rule.items.some(item => !item.done)));
    };
    return { request, tick, hasAutomation };
}

