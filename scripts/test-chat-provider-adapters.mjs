import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const root = path.resolve(import.meta.dirname, '..');
const context = vm.createContext({
    console, TextDecoder, Blob, FormData, Response, DataView, Uint8Array,
    window: {}, db: {}, document: {}, getRandomValue: value => value,
    normalizeMessagesForProvider: messages => messages, showErrorModal: () => {},
    pad: value => value, formatTimeGap: () => '', getLocalTimeInTimezone: () => '',
    filterHistoryForAI: value => value, showToast: () => {}, showAppConfirmDialog: async () => true,
    writeOvoPngMetadata: value => value, readOvoPngMetadata: () => null
});
vm.runInContext(fs.readFileSync(path.join(root, 'js/core/api-and-image-utils.js'), 'utf8'), context);
vm.runInContext(fs.readFileSync(path.join(root, 'js/modules/chat-ai/request-and-stream.js'), 'utf8'), context);
vm.runInContext(fs.readFileSync(path.join(root, 'js/modules/chat-ai/response-and-control.js'), 'utf8'), context);
vm.runInContext(fs.readFileSync(path.join(root, 'js/modules/cot_settings.js'), 'utf8'), context);

{
    const namedSticker = [
        { type: 'text', text: '[蜜蜜发送的表情包：无语]' },
        { type: 'sticker', data: 'data:image/png;base64,QUJD' }
    ];
    const withoutDescription = context.collapseStickerPartsForAI(namedSticker);
    assert.deepEqual(Array.from(withoutDescription, part => part.text), ['[蜜蜜发送的表情包：无语]']);
    assert.equal(namedSticker.length, 2);

    const withDescription = context.collapseStickerPartsForAI([
        namedSticker[0], { ...namedSticker[1], description: '翻白眼' }
    ]);
    assert.deepEqual(Array.from(withDescription, part => part.text), [
        '[蜜蜜发送的表情包：无语]（同一张表情包的画面：翻白眼）'
    ]);
    assert.equal(namedSticker[0].text, '[蜜蜜发送的表情包：无语]');

    const legacy = context.collapseStickerPartsForAI([{ type: 'sticker', description: '翻白眼' }]);
    assert.deepEqual(Array.from(legacy, part => part.text), ['[一个表情包，画面：翻白眼]']);
}

{
    const prepared = context.prepareAiProviderRequest({
        url: 'https://api.anthropic.test', key: 'secret', model: 'claude-3-7-sonnet', apiProtocol: 'anthropic', provider: 'claude'
    }, {
        model: 'claude-3-7-sonnet', messages: [{ role: 'user', content: [
            { type: 'text', text: '看图' },
            { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,QUJD' } }
        ] }], __ovoThinking: { enabled: true, effort: 'low' }
    }, { 'Content-Type': 'application/json', Authorization: 'Bearer secret' }, 'https://wrong.test/v1/chat/completions', false);
    assert.equal(prepared.endpoint, 'https://api.anthropic.test/v1/messages');
    assert.equal(prepared.body.messages[0].content[1].source.media_type, 'image/jpeg');
    assert.equal(prepared.body.messages[0].content[1].source.data, 'QUJD');
    assert.equal(prepared.body.thinking.type, 'enabled');
    assert.equal(prepared.body.thinking.budget_tokens, 2048);
    assert.equal(prepared.headers.Authorization, undefined);
    assert.equal(prepared.headers['x-api-key'], 'secret');
}

{
    const prepared = context.prepareAiProviderRequest({
        url: 'https://generativelanguage.googleapis.com', key: 'secret', model: 'gemini-3-flash-preview', apiProtocol: 'gemini', provider: 'gemini'
    }, {
        messages: [{ role: 'user', content: [
            { type: 'text', text: '看图' },
            { type: 'image_url', image_url: { url: 'data:image/png;base64,QUJD' } }
        ] }], __ovoThinking: { enabled: true, effort: 'low' }
    }, { 'Content-Type': 'application/json' }, '', false);
    assert.equal(prepared.body.contents[0].parts[1].inlineData.mimeType, 'image/png');
    assert.equal(prepared.body.generationConfig.thinkingConfig.thinkingLevel, 'low');
    const extracted = context.extractAiProviderResponse({ candidates: [{ content: { parts: [
        { thought: true, text: '内部思考' }, { text: '最终' }, { text: '回复' }
    ] } }] }, 'gemini');
    assert.equal(extracted.reasoning, '内部思考');
    assert.equal(extracted.content, '最终回复');
}

{
    const settings = {
        url: 'https://generativelanguage.googleapis.com', key: 'secret', model: 'gemini-3.7-flash', apiProtocol: 'gemini', provider: 'gemini'
    };
    const lowest = context.prepareAiProviderRequest(settings, {
        messages: [{ role: 'user', content: '直接回答' }],
        __ovoThinking: { enabled: false, incompatible: 'lowest' }
    }, { 'Content-Type': 'application/json' }, '', false);
    assert.equal(lowest.body.generationConfig.thinkingConfig.thinkingLevel, 'low');

    const providerDefault = context.prepareAiProviderRequest(settings, {
        messages: [{ role: 'user', content: '直接回答' }],
        __ovoThinking: { enabled: false, incompatible: 'provider_default' }
    }, { 'Content-Type': 'application/json' }, '', false);
    assert.equal(providerDefault.body.generationConfig.thinkingConfig, undefined);

    const automatic = context.prepareAiProviderRequest(settings, {
        messages: [{ role: 'user', content: '自行决定' }],
        __ovoThinking: { enabled: true, effort: 'auto', incompatible: 'error' }
    }, { 'Content-Type': 'application/json' }, '', false);
    assert.equal(automatic.body.generationConfig.thinkingConfig, undefined);

    assert.throws(() => context.prepareAiProviderRequest(settings, {
        messages: [{ role: 'user', content: '最低思考' }],
        __ovoThinking: { enabled: true, effort: 'minimal', incompatible: 'error' }
    }, { 'Content-Type': 'application/json' }, '', false), /不支持思考等级/);
}

{
    const settings = { url: 'https://api.test', key: 'test', apiProtocol: 'gemini', provider: 'gemini' };
    const messages = [{ role: 'user', content: '你好' }];
    const quick = context.toGeminiContents([...messages, context.buildCotReplyPrefill(true)]);
    for (const [model, supportsMax] of [
        ['gemini-3.8-flash', false],
        ['gemini-4-argon', false],
        ['gemini-4-carbon', false],
        ['gemini-4-hydrogen', true],
        ['gemini-4-neon', true],
        ['中转站_Gemini-4-Carbon[免费]', false],
        ['relay/GEMINI-4-HYDROGEN-fast', true],
        ['models/gemini-4-neon:online', true]
    ]) {
        const prepare = (effort, incompatible = 'error') => context.prepareAiProviderRequest(
            { ...settings, model }, { messages, __ovoThinking: { enabled: true, effort, incompatible } }
        ).body.generationConfig?.thinkingConfig;
        const low = model === 'gemini-3.8-flash' ? 'low' : 'LOW';
        for (const effort of ['low', 'medium', 'high']) {
            const config = prepare(effort);
            assert.equal(config?.thinkingLevel, low === 'low' ? effort : effort.toUpperCase(), `${model} / ${effort}`);
            assert.equal(config.thinkingBudget, undefined);
        }
        if (supportsMax) assert.equal(prepare('max').thinkingLevel, 'XHIGH', model);
        else assert.throws(() => prepare('max'), /不支持思考等级/);
        assert.equal(prepare('auto'), undefined);
        assert.equal(prepare('minimal', 'lowest').thinkingLevel, low);
        assert.equal(prepare('minimal', 'provider_default'), undefined);
        const request = context.prepareAiProviderRequest({ ...settings, model }, {
            contents: quick.contents, __ovoThinking: { enabled: false }
        });
        assert.equal(request.body.generationConfig.thinkingConfig?.thinkingLevel, low, model);
        assert.ok(request.endpoint.includes(encodeURIComponent(model)));
    }
    assert.equal(context.getGeminiThinkingLevels('notgemini-4-carbon'), null);
    assert.equal(context.getGeminiThinkingLevels('gemini-4-neonx'), null);
}

{
    const fields = new Map(['cot-native-effort', 'cot-native-failure', 'cot-prefill-mode'].map(id => [id, { value: '' }]));
    context.document.getElementById = id => fields.get(id) || null;
    let saves = 0;
    context.saveGlobalSettings = async () => { saves++; };
    context.db.cotSettings = { enabled: true };
    context.db.cotPresets = [{ id: 'default', items: [{ enabled: true, content: '现有思考指令' }] }];

    context.loadCotModePolicy();
    assert.equal(fields.get('cot-native-effort').value, 'default');
    assert.equal(fields.get('cot-native-failure').value, 'error');
    assert.equal(fields.get('cot-prefill-mode').value, 'auto');
    await context.saveCotModePolicy();
    assert.equal(saves, 0);
    assert.equal(context.db.cotSettings.modePolicies, undefined);

    const legacyOptions = { runMode: 'preset', displayMode: 'summary', triggerMode: 'legacy', prefillContent: '[旧预填]' };
    context.db.cotSettings.modePolicies = { chat: legacyOptions };
    await context.saveCotModePolicy();
    assert.equal(saves, 1);
    assert.equal(context.db.cotSettings.modePolicies.chat.prefillContent, '[旧预填]');
    const policyContext = { mode: 'chat', presetId: 'default', cotEnabled: true };
    const messages = [{ role: 'user', content: '你好' }];
    const chat = await context.applyConfiguredCotPolicy(messages, policyContext);
    assert.equal(chat.displayMode, 'summary');
    assert.deepEqual(Array.from(chat.messages.slice(-2), message => message.content), ['[incipere]', '<thinking>']);

    const settings = { provider: 'gemini', apiProtocol: 'gemini', model: 'gemini-3.7-flash', url: 'https://api.test', key: 'secret' };
    const gemini = await context.applyConfiguredCotPolicy(messages, { ...policyContext, ...settings });
    const prepared = context.prepareAiProviderRequest(settings, { messages: gemini.messages, __ovoThinking: gemini.nativeThinking }, {}, '', false);
    assert.equal(gemini.nativeThinking, null);
    assert.equal(prepared.body.generationConfig?.thinkingConfig, undefined);
    assert.deepEqual(Array.from(gemini.messages, message => message.content), ['你好', '现有思考指令']);

    fields.get('cot-prefill-mode').value = 'real';
    await context.saveCotModePolicy();
    const customPrefill = await context.applyConfiguredCotPolicy(messages, policyContext);
    assert.equal(customPrefill.messages.at(-1).content, '[旧预填]');

    delete context.db.cotSettings.modePolicies.chat;
    await context.saveCotModePolicy();
    const defaultPrefill = await context.applyConfiguredCotPolicy(messages, policyContext);
    assert.equal(defaultPrefill.messages.at(-1).content, '<thinking>');
    assert.equal(defaultPrefill.messages.at(-1).__ovoReplyPrefill, 'custom');

    fields.get('cot-prefill-mode').value = 'simulated';
    await context.saveCotModePolicy();
    const simulatedPrefill = await context.applyConfiguredCotPolicy(messages, policyContext);
    assert.equal(simulatedPrefill.messages.at(-1).role, 'user');
    assert.match(simulatedPrefill.messages.at(-1).content, /<thinking>/);

    fields.get('cot-prefill-mode').value = 'auto';
    await context.saveCotModePolicy();
    assert.equal(context.db.cotSettings.modePolicies.chat, undefined);

    context.db.cotSettings.modePolicies.chat = { runMode: 'preset', nativeEffort: '', nativeFailure: 'lowest', prefillMode: 'off', triggerMode: 'off' };
    context.loadCotModePolicy();
    assert.equal(fields.get('cot-native-effort').value, 'off');
    const oldPolicy = await context.applyConfiguredCotPolicy(messages, { ...policyContext, ...settings });
    assert.equal(oldPolicy.nativeThinking.enabled, false);
    assert.equal(oldPolicy.nativeThinking.incompatible, 'lowest');
    assert.deepEqual(Array.from(oldPolicy.messages, message => message.content), ['你好', '现有思考指令']);
}

{
    const history = [{ role: 'assistant', content: '上一段真实回复' }, { role: 'user', content: '继续' }];
    const builtin = context.buildCotReplyPrefill(false);
    const settings = { url: 'https://api.test', key: 'secret', provider: 'claude', apiProtocol: 'anthropic' };
    const oldClaude = context.prepareAiProviderRequest({ ...settings, model: 'claude-haiku-4-5-20251001' }, { messages: [...history, builtin] });
    assert.equal(oldClaude.body.messages.at(-1).content, '<thinking>');
    assert.equal(oldClaude.prefill.sent, true);
    const newClaude = context.prepareAiProviderRequest({ ...settings, model: 'claude-sonnet-5-5' }, { messages: [...history, builtin], temperature: 0.7 });
    assert.equal(newClaude.body.messages.at(-1).role, 'user');
    assert.equal(newClaude.body.messages[0].content, history[0].content);
    assert.equal(newClaude.body.temperature, undefined);
    const unknown = context.prepareAiProviderRequest({ ...settings, provider: 'deepseek', apiProtocol: 'deepseek', model: 'deepseek-chat' }, { messages: [...history, builtin] });
    assert.equal(unknown.body.messages.at(-1).role, 'user');

    const gemini = { ...settings, provider: 'gemini', apiProtocol: 'gemini', model: 'gemini-4-argon' };
    const quick = context.buildCotReplyPrefill(true);
    const quickDraft = context.toGeminiContents([...history, quick]);
    const quickRequest = context.prepareAiProviderRequest(gemini, { contents: quickDraft.contents, __ovoThinking: { enabled: false, incompatible: 'error' } });
    assert.equal(quickRequest.body.generationConfig.thinkingConfig.thinkingLevel, 'LOW');
    assert.equal(quickRequest.body.generationConfig.thinkingConfig.thinkingBudget, undefined);
    assert.equal(quickRequest.body.contents.at(-1).role, 'user');
    assert.doesNotMatch(JSON.stringify(quickRequest.body), /__ovoReplyPrefill|\[finire\]/);

    const custom = { role: 'assistant', content: '特定开头', __ovoReplyPrefill: 'custom' };
    const nativeDraft = { contents: context.toGeminiContents([...history, custom]).contents };
    const direct = context.prepareAiProviderRequest(gemini, nativeDraft);
    assert.equal(direct.prefill.simulated, true);
    assert.match(direct.body.systemInstruction.parts[0].text, /特定开头/);
    assert.equal(direct.body.contents.at(-1).role, 'user');

    const relayModel = '公益站_custom-Gemini-4-Argon[免费]';
    const relayNative = context.prepareAiProviderRequest({ ...gemini, model: relayModel }, { contents: quickDraft.contents });
    assert.equal(relayNative.body.generationConfig.thinkingConfig.thinkingLevel, 'LOW');
    assert.equal(relayNative.body.contents.at(-1).role, 'user');
    assert.ok(relayNative.endpoint.includes(encodeURIComponent(relayModel)));
    const relayCompat = context.prepareAiProviderRequest({ ...settings, apiProtocol: 'openai_chat', model: relayModel },
        { model: relayModel, messages: [...history, custom] });
    assert.equal(relayCompat.prefill.simulated, true);
    assert.equal(relayCompat.body.model, relayModel);
    assert.equal(relayCompat.body.generationConfig, undefined);
    assert.equal(context.getReplyPrefillSupport('anthropic', 'relay/公益-CLAUDE-SONNET-4.6(免费)'), 'unsupported');
    assert.equal(context.getReplyPrefillSupport('anthropic', 'relay_Claude-Haiku-4-5[free]'), 'supported');
    assert.equal(context.getReplyPrefillSupport('gemini', 'notgemini-4-argon'), 'unknown');

    const fallback = context.prepareAiProviderRequest({ ...settings, model: 'claude-sonnet-4-6', _roleBinding: {} }, nativeDraft);
    assert.equal(fallback.prefill.simulated, true);
    assert.equal(fallback.body.messages[0].content[0].text, history[0].content);

    const prepare = mode => context.prepareAiProviderRequest({ ...gemini, model: 'unknown-alias' }, nativeDraft, {}, '', false, { mode });
    const attempts = [];
    const errorText = 'Please ensure that multiturn requests end with a user role or a function response.';
    const recovered = await context.sendWithReplyPrefillRetry(prepare(), request => {
        attempts.push(request.body);
        return attempts.length === 1 ? new Response(errorText, { status: 400 }) : new Response('{}');
    }, prepare, null, false);
    assert.equal(recovered.ok, true);
    assert.equal(attempts.length, 2);
    assert.equal(attempts[0].contents.at(-1).role, 'model');
    assert.equal(attempts[1].contents.at(-1).role, 'user');
    assert.equal(attempts[1].contents[0].parts[0].text, history[0].content);
    assert.doesNotMatch(JSON.stringify(attempts), /__ovoReplyPrefill/);

    const invalidParameter = new Response('Invalid temperature', { status: 400 });
    assert.equal(await context.sendWithReplyPrefillRetry(prepare(), () => invalidParameter,
        () => assert.fail('无关的 400 不应重试'), null, false), invalidParameter);
    assert.equal(await invalidParameter.text(), 'Invalid temperature');
}

{
    const extracted = context.extractAiProviderResponse({ choices: [{ message: { content: '回答', reasoning_content: '推理' } }] }, 'deepseek');
    assert.equal(extracted.content, '回答');
    assert.equal(extracted.reasoning, '推理');
}

{
    const thinkingDelta = context.extractAiProviderResponse({ type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: '内部思考' } }, 'anthropic', true);
    const textDelta = context.extractAiProviderResponse({ type: 'content_block_delta', delta: { type: 'text_delta', text: '回答' } }, 'anthropic', true);
    assert.equal(thinkingDelta.reasoning, '内部思考');
    assert.equal(thinkingDelta.content, '');
    assert.equal(textDelta.content, '回答');
    const compatible = context.extractAiProviderResponse({ choices: [{ message: { content: '回答', reasoning_details: [{ type: 'reasoning.text', text: '兼容推理' }] } }] }, 'newapi');
    assert.equal(compatible.reasoning, '兼容推理');
    const compatibleDelta = context.extractAiProviderResponse({ choices: [{ delta: { reasoning_content: '流式推理' } }] }, 'deepseek', true);
    assert.equal(compatibleDelta.reasoning, '流式推理');
}

{
    const extracted = context.extractThinkingBlocks('<thinking>原生思考</thinking>\n<think>预设思考</think>\n[角色的消息：回答]');
    assert.equal(extracted.thinking, '<thinking>原生思考\n\n预设思考</thinking>');
    assert.equal(extracted.content.trim(), '[角色的消息：回答]');
    assert.equal(context.restoreMissingThinkingStart('预设思考</think>\n回答', true, {}), '<think>预设思考</think>\n回答');
    assert.equal(context.restoreMissingThinkingStart('<thinking>已有标签</thinking>\n回答', true, {}), '<thinking>已有标签</thinking>\n回答');
    assert.equal(context.restoreMissingThinkingStart('自定义思考</analysis>回答', true, { _cotTagStart: '<analysis>', _cotTagEnd: '</analysis>' }), '<analysis>自定义思考</analysis>回答');
    const hybrid = context.extractThinkingBlocks('<thinking>原生思考</thinking>\n' + context.restoreMissingThinkingStart('预设思考</think>\n回答', true, {}));
    assert.equal(hybrid.thinking, '<thinking>原生思考\n\n预设思考</thinking>');
    assert.equal(hybrid.content.trim(), '回答');
}

{
    context.db.cotSettings = { enabled: true };
    const events = [
        { type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: '流式思考' } },
        { type: 'content_block_delta', delta: { type: 'text_delta', text: '回答' } }
    ].map(event => `data: ${JSON.stringify(event)}\n\n`).join('') + 'data: [DONE]\n\n';
    const full = await context.processStream(new Response(events), {}, 'anthropic', 'chat-1', 'private');
    assert.equal(full, '<thinking>流式思考</thinking>\n回答');
}

{
    const ids = context.getLatestConversationTurnIds([
        { id: 'a1', role: 'user' }, { id: 'b1', role: 'assistant' },
        { id: 'a2-1', role: 'user' }, { id: 'a2-2', role: 'user' }
    ]);
    assert.deepEqual(Array.from(ids), ['a2-1', 'a2-2']);
    const protectedTurn = context.protectLatestConversationTurn([
        { role: 'system', content: 'system' },
        { role: 'user', content: 'A1', __ovoMessageId: 'a1' },
        { role: 'assistant', content: 'B1', __ovoMessageId: 'b1' },
        { role: 'user', content: 'A2.1', __ovoMessageId: 'a2-1' },
        { role: 'user', content: 'A2.2', __ovoMessageId: 'a2-2' },
        { role: 'user', content: 'CoT trigger' },
        { role: 'assistant', content: 'prefill' }
    ], ids);
    assert.deepEqual(Array.from(protectedTurn.messages, message => message.content), ['system', 'A1', 'B1', 'CoT trigger', 'A2.1', 'A2.2', 'prefill']);

    const prepared = context.prepareAiProviderRequest({
        url: 'https://api.anthropic.test', key: 'secret', model: 'claude-test', apiProtocol: 'anthropic', provider: 'claude'
    }, { model: 'claude-test', messages: protectedTurn.messages }, { Authorization: 'Bearer secret' }, '', false);
    const check = context.validateAndStripLatestTurnProtection(prepared.body, prepared.protocol, ids);
    assert.equal(check.valid, true);
    assert.equal(JSON.stringify(prepared.body).includes('__ovoMessage'), false);

    const overwritten = context.prepareAiProviderRequest({
        url: 'https://proxy.test', key: 'secret', model: 'model', provider: 'newapi', customBody: { messages: [{ role: 'user', content: 'stale' }] }
    }, { model: 'model', messages: protectedTurn.messages }, { Authorization: 'Bearer secret' }, '', false);
    const failedCheck = context.validateAndStripLatestTurnProtection(overwritten.body, overwritten.protocol, ids);
    assert.equal(failedCheck.valid, false);
    assert.deepEqual(Array.from(failedCheck.missingIds), ['a2-1', 'a2-2']);
}

console.log('Chat provider adapter tests passed: provider conversion, reasoning, and latest-turn protection.');
