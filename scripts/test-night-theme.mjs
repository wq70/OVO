import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../js/core/appearance.js', import.meta.url), 'utf8');
const cacheKey = 'ovo:first-paint-appearance';

function boot(saved, hour, minute, { failStorage = false } = {}) {
    const themeColor = { content: '#ffffff' };
    const callbacks = [];
    const activeClasses = new Set();
    const data = new Map(saved ? [[cacheKey, JSON.stringify(saved)]] : []);
    const document = {
        documentElement: { dataset: {} },
        body: null,
        querySelector: () => themeColor,
        dispatchEvent: event => callbacks.push(event.type),
    };
    class Clock extends Date {
        constructor() { super(2026, 10, 28, hour, minute); }
    }
    const window = {};
    const localStorage = {
        getItem(key) { if (failStorage) throw new Error('blocked'); return data.get(key); },
        setItem(key, value) { if (failStorage) throw new Error('blocked'); data.set(key, value); },
    };
    vm.runInNewContext(source, { document, window, localStorage, Date: Clock, Event });
    const appearance = window.OvoAppearance;
    document.body = { classList: { toggle: (key, value) => value ? activeClasses.add(key) : activeClasses.delete(key) } };
    appearance.mountBody();
    return { appearance, document, themeColor, data, callbacks, activeClasses };
}

const manual = boot({ enabled: true }, 12, 0);
assert.equal(manual.document.documentElement.dataset.ovoTheme, 'dark');
assert.equal(manual.themeColor.content, '#101417');
assert.equal(manual.activeClasses.has('night-mode-active'), true);
assert.deepEqual(manual.callbacks, []);
assert.equal(manual.appearance.apply({ enabled: false, auto: true }), false);
assert.equal(manual.activeClasses.has('night-mode-active'), false);
assert.equal(manual.themeColor.content, '#ffffff');
assert.deepEqual(manual.callbacks, ['ovo:appearance-change']);
manual.appearance.remember({ enabled: true, auto: true, startTime: '22:00', endTime: '07:00', customCss: 'example' });
assert.deepEqual(JSON.parse(manual.data.get(cacheKey)), { enabled: true, auto: true, startTime: '22:00', endTime: '07:00' });

const overnight = { enabled: true, auto: true, startTime: '22:00', endTime: '07:00' };
assert.equal(boot(overnight, 22, 0).document.documentElement.dataset.ovoTheme, 'dark');
assert.equal(boot(overnight, 6, 59).document.documentElement.dataset.ovoTheme, 'dark');
assert.equal(boot(overnight, 7, 0).document.documentElement.dataset.ovoTheme, 'light');
assert.equal(boot(overnight, 21, 59).document.documentElement.dataset.ovoTheme, 'light');
assert.equal(boot({ ...overnight, startTime: '11:00', endTime: '13:30' }, 12, 0).document.documentElement.dataset.ovoTheme, 'dark');
assert.equal(boot({ ...overnight, startTime: '22:5', endTime: '7:00:00' }, 22, 4).document.documentElement.dataset.ovoTheme, 'light');
assert.equal(boot({ ...overnight, startTime: 'invalid' }, 23, 0).document.documentElement.dataset.ovoTheme, 'dark');

const blocked = boot(null, 23, 0, { failStorage: true });
assert.doesNotThrow(() => blocked.appearance.remember(overnight));
assert.equal(blocked.appearance.apply(overnight), true);
assert.equal(blocked.activeClasses.has('night-mode-active'), true);
console.log('Night theme checks passed: first paint, manual mode, schedule boundaries, cache projection and blocked storage.');
