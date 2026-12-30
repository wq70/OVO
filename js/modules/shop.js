// SVG 图标库
const ShopIcons = {
    food: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8h1a4 4 0 0 1 0 8h-1"></path><path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z"></path><line x1="6" y1="1" x2="6" y2="4"></line><line x1="10" y1="1" x2="10" y2="4"></line><line x1="14" y1="1" x2="14" y2="4"></line></svg>`, // 汉堡/饮料
    gift: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 12 20 22 4 22 4 12"></polyline><rect x="2" y="7" width="20" height="5"></rect><line x1="12" y1="22" x2="12" y2="7"></line><path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z"></path><path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z"></path></svg>`, // 礼物盒
    gadget: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="2" width="14" height="20" rx="2" ry="2"></rect><line x1="12" y1="18" x2="12.01" y2="18"></line></svg>`, // 手机/数码
    pill: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.5 20.5l10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7z"></path><line x1="8.5" y1="8.5" x2="15.5" y2="15.5"></line></svg>`, // 药丸
    mystery: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"></path><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>`, // 问号/盲盒
    flower: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 7.5a4.5 4.5 0 1 1 4.5 4.5M12 7.5A4.5 4.5 0 1 0 7.5 12M12 7.5V9m-4.5 3a4.5 4.5 0 1 1 4.5 4.5M7.5 12H9m3 4.5a4.5 4.5 0 1 1 4.5-4.5M12 16.5V15m4.5-3a4.5 4.5 0 1 0-4.5-4.5M16.5 12H15m-3 9v-6m0 0L8 12m4 6 4-6M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18z"></path></svg>`, // 花
    clothes: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.38 3.46L16 2a4 4 0 0 1-8 0L3.62 3.46a2 2 0 0 0-1.34 2.23l.58 3.47a1 1 0 0 0 .99.84H6v10c0 1.1.9 2 2 2h8a2 2 0 0 0 2-2V10h2.15a1 1 0 0 0 .99-.84l.58-3.47a2 2 0 0 0-1.34-2.23z"></path></svg>` // 衣服
};

// 全局商城状态
let shopState = {
    items: {
        recommend: [],
        food: [],
        general: [],
        guess: [],
        character_choice: []
    },
    banner: null,
    currentTab: 'recommend',
    selectedItem: null, // 仅用于兼容旧逻辑或单品详情
    loadingChats: new Set(),
    cart: [] // 购物车数组: [{ item, quantity }]
};

// 渲染 Tabs
function renderShopTabs() {
    const tabsContainer = document.querySelector('.shop-tabs');
    if (!tabsContainer) return;

    tabsContainer.innerHTML = '';
    
    let tabs = [
        { id: 'recommend', name: '🔥 推荐' },
        { id: 'food', name: '🍔 食堂' },
        { id: 'general', name: '🛍️ 百货' },
        { id: 'guess', name: '❤️ 猜你喜欢' },
        { id: 'character_choice', name: '👀 Ta想买？' }
    ];

    // 合并自定义分类
    const customCategories = getCustomCategories();
    if (customCategories.length > 0) {
        tabs = tabs.concat(customCategories);
    }

    tabs.forEach(tab => {
        const el = document.createElement('div');
        el.className = `shop-tab-item ${shopState.currentTab === tab.id ? 'active' : ''}`;
        el.textContent = tab.name;
        el.dataset.id = tab.id;
        el.onclick = () => switchShopTab(tab.id);
        tabsContainer.appendChild(el);
    });
}

// 初始化商城
function initShopSystem() {
    console.log('initShopSystem called');
    // 渲染 Tab
    renderShopTabs();

    // 绑定下单按钮事件
    const confirmBtn = document.getElementById('shop-delivery-confirm');
    if (confirmBtn) {
        confirmBtn.onclick = confirmPurchase;
    }

    // 绑定刷新按钮事件
    const refreshBtn = document.getElementById('shop-refresh-btn');
    if (refreshBtn) {
        refreshBtn.onclick = forceRefreshShop;
    }

    // 绑定更多按钮事件
    const moreBtn = document.getElementById('shop-more-btn');
    console.log('Binding shop-more-btn, element found:', !!moreBtn);
    if (moreBtn) {
        moreBtn.onclick = () => {
            console.log('shop-more-btn clicked');
            const sheet = document.getElementById('shop-more-actionsheet');
            if (sheet) {
                sheet.classList.add('visible');
                document.getElementById('shop-category-manage-btn').focus({ preventScroll: true });
            } else {
                console.error('shop-more-actionsheet not found');
            }
        };
    }

    // 绑定更多菜单取消
    const moreCancelBtn = document.getElementById('shop-more-cancel-btn');
    if (moreCancelBtn) {
        moreCancelBtn.onclick = () => {
            document.getElementById('shop-more-actionsheet').classList.remove('visible');
        };
    }

    // 绑定提取商品按钮
    const pickupBtn = document.getElementById('shop-pickup-btn');
    if (pickupBtn) {
        pickupBtn.onclick = () => {
            document.getElementById('shop-more-actionsheet').classList.remove('visible');
            document.getElementById('shop-pickup-modal').classList.add('visible');
        };
    }

    // 绑定提取弹窗取消
    const pickupCancelBtn = document.getElementById('shop-pickup-cancel');
    if (pickupCancelBtn) {
        pickupCancelBtn.onclick = () => {
            document.getElementById('shop-pickup-modal').classList.remove('visible');
        };
    }

    // 绑定提取确认
    const pickupConfirmBtn = document.getElementById('shop-pickup-confirm');
    if (pickupConfirmBtn) {
        pickupConfirmBtn.onclick = handlePickupConfirm;
    }

    // 绑定分类管理按钮
    const categoryManageBtn = document.getElementById('shop-category-manage-btn');
    if (categoryManageBtn) {
        categoryManageBtn.onclick = () => {
            document.getElementById('shop-more-actionsheet').classList.remove('visible');
            openCategoryManager();
        };
    }

    // 绑定分类管理模态框按钮
    const addCategoryBtn = document.getElementById('shop-add-category-btn');
    if (addCategoryBtn) {
        addCategoryBtn.onclick = addCategory;
    }

    const modal = document.getElementById('shop-category-manage-modal');
    const done = document.getElementById('shop-category-close-btn');
    const formatControls = modal.querySelector('.shop-format-options');
    formatControls.onchange = event => saveShopPreference('format', event.target.value);
    document.getElementById('shop-item-count').onchange = saveItemCount;
    done.onclick = () => closeCategoryManager();
    modal.onclick = event => {
        if (event.target === modal) closeCategoryManager();
    };
    modal.onkeydown = event => {
        const first = formatControls.querySelector(':checked');
        if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            closeCategoryManager();
        } else if (event.key === 'Tab' && event.target === (event.shiftKey ? first : done)) {
            event.preventDefault();
            (event.shiftKey ? done : first).focus();
        }
    };
    window.addEventListener('popstate', event => {
        if (!event.state?.ovoShopSettings) closeCategoryManager(true);
    });

    // 初始化购物车 UI
    initCartUI();
}

// --- 自定义分类管理 ---

function getShopSettings() {
    const chat = db.characters.find(c => c.id === currentChatId);
    if (chat && chat.shopSettings) {
        return chat.shopSettings;
    }
    return { customCategories: [], itemCount: 8 };
}

async function saveShopSettings(settings) {
    const chat = db.characters.find(c => c.id === currentChatId);
    if (!chat) return;
    chat.shopSettings = settings;
    await dexieDB.characters.update(chat.id, { shopSettings: chat.shopSettings });
}

function getCustomCategories() {
    const settings = getShopSettings();
    return settings.customCategories || [];
}

async function saveCustomCategories(categories) {
    const settings = getShopSettings();
    settings.customCategories = categories;
    await saveShopSettings(settings);
}

async function saveShopPreference(key, value) {
    const chat = db.characters.find(c => c.id === currentChatId);
    if (!chat) return;
    const before = chat.shopSettings;
    const settings = { ...getShopSettings(), [key]: value };
    chat.shopSettings = settings;
    try {
        const updated = await dexieDB.characters.update(chat.id, { shopSettings: settings });
        if (updated === 0) throw new Error('找不到当前会话');
    } catch (error) {
        if (chat.shopSettings !== settings) return;
        chat.shopSettings = before;
        if (currentChatId === chat.id) {
            syncShopPreferences();
            showToast('商城设置保存失败，请重试');
        }
    }
}

function saveItemCount() {
    const input = document.getElementById('shop-item-count');
    const count = Math.min(50, parseInt(input.value, 10) || 8);
    input.value = count < 1 ? 8 : count;
    return saveShopPreference('itemCount', Number(input.value));
}

function syncShopPreferences() {
    const settings = getShopSettings();
    const format = settings.format === 'xml' ? 'xml' : 'json';
    document.querySelector(`input[name="shop-format"][value="${format}"]`).checked = true;
    document.getElementById('shop-item-count').value = settings.itemCount || 8;
}

function openCategoryManager() {
    const modal = document.getElementById('shop-category-manage-modal');
    syncShopPreferences();
    renderCategoryList();
    for (const sibling of modal.parentElement.children) {
        if (sibling !== modal && !sibling.inert) {
            sibling.inert = true;
            sibling.dataset.shopSettingsPaused = '';
        }
    }
    modal.classList.add('visible');
    modal.querySelector('.modal-window').scrollTop = 0;
    modal.querySelector('input:checked').focus({ preventScroll: true });
    history.pushState({ ...history.state, ovoShopSettings: true }, '');
}

function closeCategoryManager(fromBack = false) {
    const modal = document.getElementById('shop-category-manage-modal');
    if (!modal.classList.contains('visible')) return;
    modal.classList.remove('visible');
    for (const sibling of modal.parentElement.querySelectorAll('[data-shop-settings-paused]')) {
        sibling.inert = false;
        delete sibling.dataset.shopSettingsPaused;
    }
    renderShopTabs();
    document.getElementById('shop-more-btn').focus({ preventScroll: true });
    if (!fromBack && history.state?.ovoShopSettings) history.back();
}

function renderCategoryList() {
    const list = document.getElementById('shop-category-list');
    const categories = getCustomCategories();
    
    if (categories.length === 0) {
        list.innerHTML = '<div style="text-align:center; color:var(--ovo-night-muted, #999); padding:20px;">暂无自定义分类</div>';
        return;
    }

    list.innerHTML = categories.map((cat, index) => `
        <div style="display:flex; justify-content:space-between; align-items:center; padding:10px; border-bottom:1px solid var(--ovo-night-line, #eee);">
            <div style="flex:1;">
                <div style="font-weight:bold;">${shopXmlText(cat.name)} <span style="font-weight:normal; color:var(--ovo-night-muted, #999); font-size:12px;">(${shopXmlText(cat.id)})</span></div>
                <div style="font-size:12px; color:var(--ovo-night-text, #666);">${shopXmlText(cat.prompt)}</div>
            </div>
            <button class="btn btn-danger btn-small" onclick="deleteCategory(${index})" style="margin-left:10px;">删除</button>
        </div>
    `).join('');
}

async function addCategory() {
    const idInput = document.getElementById('shop-cat-id');
    const nameInput = document.getElementById('shop-cat-name');
    const promptInput = document.getElementById('shop-cat-prompt');
    
    const id = idInput.value.trim();
    const name = nameInput.value.trim();
    const prompt = promptInput.value.trim();

    if (!id || !name || !prompt) {
        showToast('请填写完整信息');
        return;
    }

    // 检查 ID 是否冲突 (包括默认分类)
    const defaultIds = ['recommend', 'food', 'general', 'guess', 'character_choice'];
    const currentCategories = getCustomCategories();
    if (defaultIds.includes(id) || currentCategories.some(c => c.id === id)) {
        showToast('分类 ID 已存在，请更换');
        return;
    }

    currentCategories.push({ id, name, prompt });
    await saveCustomCategories(currentCategories);
    
    // 清空输入
    idInput.value = '';
    nameInput.value = '';
    promptInput.value = '';
    
    renderCategoryList();
    showToast('添加成功');
}

async function deleteCategory(index) {
    if (!confirm('确定要删除这个分类吗？')) return;
    
    const categories = getCustomCategories();
    categories.splice(index, 1);
    await saveCustomCategories(categories);
    renderCategoryList();
}

// 将 deleteCategory 暴露给全局以便 HTML onclick 调用
window.deleteCategory = deleteCategory;

// 处理提取商品确认
async function handlePickupConfirm() {
    const input = document.getElementById('shop-pickup-input');
    const code = input.value.trim();
    
    if (!code) {
        showToast('请输入口令');
        return;
    }

    // 查找匹配的订单
    const chat = db.characters.find(c => c.id === currentChatId);
    if (!chat) return;

    let found = false;
    let foundItemName = '';

    // 遍历历史记录查找未提取的自提订单
    // 格式: [A为B下单了：自提口令: xxx|金额|商品清单]
    // 注意：口令匹配忽略大小写和空格
    for (let i = chat.history.length - 1; i >= 0; i--) {
        const msg = chat.history[i];
        if (msg.role === 'assistant' && !msg.isPickedUp) {
            const match = msg.content.match(/\[.*?为.*?下单了：自提口令:\s*(.*?)\|.*?\|(.*?)\]/);
            if (match) {
                const msgCode = match[1].trim();
                const items = match[2].trim();
                
                if (msgCode.toLowerCase() === code.toLowerCase()) {
                    // 匹配成功
                    msg.isPickedUp = true;
                    found = true;
                    foundItemName = items;
                    break; // 只提取最近的一单，或者全部提取？这里假设一次提取一单
                }
            }
        }
    }

    if (found) {
        await saveData();
        document.getElementById('shop-pickup-modal').classList.remove('visible');
        input.value = '';
        
        // 刷新聊天界面以显示商品名
        renderMessages(false, false); // 重新渲染，不强制滚动
        
        // 弹窗提示成功
        alert(`提取成功！\n你获得了：${foundItemName}`);
        
        // 可选：发送一条系统消息或用户消息确认
        // sendSystemMessage(`成功提取了 ${foundItemName}`);
    } else {
        showToast('口令无效或商品已被提取');
    }
}

function initCartUI() {
    // 移除可能存在的旧元素
    const oldFab = document.querySelector('.shop-cart-fab');
    if (oldFab) oldFab.remove();
    const oldPanel = document.querySelector('.shop-cart-panel');
    if (oldPanel) oldPanel.remove();
    const oldOverlay = document.querySelector('.shop-cart-overlay');
    if (oldOverlay) oldOverlay.remove();

    const shopScreen = document.getElementById('shop-screen');
    if (!shopScreen) return;

    // 1. 创建悬浮球 (Ins风胶囊)
    const fab = document.createElement('div');
    fab.className = 'shop-cart-fab';
    fab.innerHTML = `
        <div class="shop-cart-content">
            <div class="shop-cart-icon">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"></path><line x1="3" y1="6" x2="21" y2="6"></line><path d="M16 10a4 4 0 0 1-8 0"></path></svg>
            </div>
            <div class="shop-cart-price-group">
                <span class="shop-cart-divider"></span>
                <span class="shop-cart-total">¥0.00</span>
            </div>
        </div>
        <div class="shop-cart-badge" style="display: none;">0</div>
    `;
    fab.onclick = toggleCartPanel;
    shopScreen.appendChild(fab);

    // 2. 创建遮罩层
    const overlay = document.createElement('div');
    overlay.className = 'shop-cart-overlay';
    overlay.onclick = closeCartPanel;
    shopScreen.appendChild(overlay);

    // 3. 创建购物车面板
    const panel = document.createElement('div');
    panel.className = 'shop-cart-panel';
    panel.innerHTML = `
        <div class="cart-header">
            <span>购物清单</span>
            <span class="cart-clear-btn" onclick="clearCart()">清空</span>
        </div>
        <div class="cart-items-container">
            <!-- 动态生成 -->
            <div class="cart-empty-tip">购物车是空的</div>
        </div>
        <div class="cart-footer">
            <div class="cart-total-price">¥0.00</div>
            <button class="cart-checkout-btn" disabled onclick="openCartDeliveryModal()">去结算</button>
        </div>
    `;
    shopScreen.appendChild(panel);
}

// 购物车操作
function addToCart(item) {
    const existing = shopState.cart.find(i => i.item.name === item.name);
    if (existing) {
        existing.quantity++;
    } else {
        shopState.cart.push({ item: item, quantity: 1 });
    }
    updateCartUI();
    
    // 简单的飞入动画效果 (可选，这里先只更新数字)
    const badge = document.querySelector('.shop-cart-badge');
    badge.classList.add('bump');
    setTimeout(() => badge.classList.remove('bump'), 200);
}

function removeFromCart(itemName) {
    const index = shopState.cart.findIndex(i => i.item.name === itemName);
    if (index > -1) {
        shopState.cart[index].quantity--;
        if (shopState.cart[index].quantity <= 0) {
            shopState.cart.splice(index, 1);
        }
        updateCartUI();
    }
}

function clearCart() {
    shopState.cart = [];
    updateCartUI();
    closeCartPanel();
}

function updateCartUI() {
    const totalCount = shopState.cart.reduce((sum, i) => sum + i.quantity, 0);
    const totalPrice = shopState.cart.reduce((sum, i) => sum + (parseFloat(i.item.price) * i.quantity), 0);

    // 更新悬浮球
    const fab = document.querySelector('.shop-cart-fab');
    const badge = document.querySelector('.shop-cart-badge');
    const priceGroup = document.querySelector('.shop-cart-price-group');
    const totalEl = document.querySelector('.shop-cart-total');

    if (totalCount > 0) {
        badge.textContent = totalCount;
        badge.style.display = 'flex';
        fab.classList.add('has-items');
        if (priceGroup) priceGroup.style.display = 'flex';
        if (totalEl) totalEl.textContent = `¥${totalPrice.toFixed(2)}`;
    } else {
        badge.style.display = 'none';
        fab.classList.remove('has-items');
        if (priceGroup) priceGroup.style.display = 'none';
    }

    // 更新面板列表
    const container = document.querySelector('.cart-items-container');
    if (shopState.cart.length === 0) {
        container.innerHTML = `<div class="cart-empty-tip">购物车是空的</div>`;
        document.querySelector('.cart-checkout-btn').disabled = true;
    } else {
        container.innerHTML = shopState.cart.map(entry => `
            <div class="cart-item-row">
                <div class="cart-item-name">${shopXmlText(entry.item.name)}</div>
                <div class="cart-item-price">¥${shopXmlText(entry.item.price)}</div>
                <div class="cart-item-controls">
                    <button class="cart-ctrl-btn minus">-</button>
                    <span class="cart-item-qty">${entry.quantity}</span>
                    <button class="cart-ctrl-btn plus">+</button>
                </div>
            </div>
        `).join('');
        container.querySelectorAll('.cart-item-row').forEach((row, index) => {
            const { item } = shopState.cart[index];
            row.querySelector('.minus').onclick = () => removeFromCart(item.name);
            row.querySelector('.plus').onclick = () => addToCart(item);
        });
        document.querySelector('.cart-checkout-btn').disabled = false;
    }

    // 更新总价
    const panelTotal = document.querySelector('.cart-total-price');
    if (panelTotal) panelTotal.textContent = `¥${totalPrice.toFixed(2)}`;
}

function toggleCartPanel() {
    const panel = document.querySelector('.shop-cart-panel');
    const overlay = document.querySelector('.shop-cart-overlay');
    if (panel.classList.contains('active')) {
        closeCartPanel();
    } else {
        panel.classList.add('active');
        overlay.classList.add('active');
    }
}

function closeCartPanel() {
    document.querySelector('.shop-cart-panel').classList.remove('active');
    document.querySelector('.shop-cart-overlay').classList.remove('active');
}

// 将 addToCart 暴露给全局以便 HTML 字符串调用（如果需要）
window.addToCart = addToCart;
window.removeFromCart = removeFromCart;
window.clearCart = clearCart;
window.openCartDeliveryModal = openCartDeliveryModal;
window.toggleCartPanel = toggleCartPanel;
window.closeCartPanel = closeCartPanel;

function displayShopData(data) {
    shopState.banner = data?.banner || null;
    shopState.items = data?.items || {};
    const tabs = Array.from(document.querySelectorAll('.shop-tabs .shop-tab-item'));
    const first = tabs.find(tab => shopState.items[tab.dataset.id]?.length);
    shopState.currentTab = first?.dataset.id || 'recommend';
    updateTabsUI(shopState.currentTab);
    if (first) renderShopContent();
    else renderShopInitialState();
}

async function openShopScreen() {
    renderShopTabs();
    switchScreen('shop-screen');
    if (shopState.loadingChats.has(currentChatId)) {
        renderShopLoading();
        return;
    }
    displayShopData(db.characters.find(c => c.id === currentChatId)?.shopData);
}

async function forceRefreshShop() {
    const chat = db.characters.find(c => c.id === currentChatId);
    if (!chat || shopState.loadingChats.has(chat.id)) return;
    const previous = chat.shopData;
    const hasItems = Object.values(previous?.items || {}).some(arr => Array.isArray(arr) && arr.length);
    if (hasItems && !confirm('确定重新进货吗？进货失败会保留原有商品。')) return;

    shopState.loadingChats.add(chat.id);
    renderShopLoading();
    try {
        const { data, count, partial, reused } = await fetchShopData(chat);
        // 新数据读取和保存都成功后，再替换当前角色的旧商品。
        const updated = await dexieDB.characters.update(chat.id, { shopData: data });
        if (updated === 0) throw new Error('找不到当前会话');
        chat.shopData = data;
        if (currentChatId !== chat.id) return;
        displayShopData(data);
        if (partial) {
            showToast(`本次进货 ${count} 件，${reused ? '未更新的分类已保留原有商品' : '部分商品数据不完整'}`);
        }
    } catch (error) {
        console.error('商城进货失败', error);
        if (currentChatId !== chat.id) return;
        if (hasItems) {
            displayShopData(previous);
            showToast('本次进货失败，已保留原有商品，请稍后重试');
        } else {
            shopState.items = {};
            shopState.banner = null;
            renderShopError();
        }
    } finally {
        shopState.loadingChats.delete(chat.id);
    }
}

// 切换 Tab
function switchShopTab(tabId) {
    if (shopState.loadingChats.has(currentChatId)) return;
    shopState.currentTab = tabId;
    updateTabsUI(tabId);
    renderShopContent();
}

function updateTabsUI(activeId) {
    const tabsContainer = document.querySelector('.shop-tabs');
    if (!tabsContainer) return;
    
    Array.from(tabsContainer.children).forEach(el => {
        if (el.dataset.id === activeId) {
            el.classList.add('active');
        } else {
            el.classList.remove('active');
        }
    });
}

function getTabName(id) {
    const map = {
        'recommend': '🔥 推荐',
        'food': '🍔 食堂',
        'general': '🛍️ 百货',
        'guess': '❤️ 猜你喜欢',
        'character_choice': '👀 Ta想买？'
    };
    
    if (map[id]) return map[id];

    // 查找自定义分类
    const customCategories = getCustomCategories();
    const found = customCategories.find(c => c.id === id);
    return found ? found.name : id;
}

// 渲染 Loading (骨架屏)
function renderShopLoading() {
    const container = document.getElementById('shop-content-container');
    container.innerHTML = `
        <div class="shop-loading-skeleton">
            <div class="skeleton-banner"></div>
            <div class="skeleton-grid">
                <div class="skeleton-card">
                    <div class="skeleton-img"></div>
                    <div class="skeleton-text"></div>
                    <div class="skeleton-text short"></div>
                </div>
                <div class="skeleton-card">
                    <div class="skeleton-img"></div>
                    <div class="skeleton-text"></div>
                    <div class="skeleton-text short"></div>
                </div>
                <div class="skeleton-card">
                    <div class="skeleton-img"></div>
                    <div class="skeleton-text"></div>
                    <div class="skeleton-text short"></div>
                </div>
                <div class="skeleton-card">
                    <div class="skeleton-img"></div>
                    <div class="skeleton-text"></div>
                    <div class="skeleton-text short"></div>
                </div>
            </div>
        </div>
    `;
}

// 渲染错误
function renderShopError() {
    const container = document.getElementById('shop-content-container');
    container.innerHTML = `
        <div class="shop-empty-state">
            <div style="font-size: 40px; margin-bottom: 10px;">🚧</div>
            <p>进货失败了，请稍后再试</p>
            <button class="btn btn-primary" onclick="forceRefreshShop()" style="margin-top: 15px;">重试</button>
        </div>
    `;
}

// 渲染初始状态（手动触发进货）
function renderShopInitialState() {
    const container = document.getElementById('shop-content-container');
    container.innerHTML = `
        <div class="shop-empty-state">
            <div style="font-size: 40px; margin-bottom: 10px;">🏪</div>
            <p>商城还没有进货哦</p>
            <button class="btn btn-primary" onclick="forceRefreshShop()" style="margin-top: 15px;">开始进货</button>
        </div>
    `;
}

function shopXmlText(value) {
    return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

function buildShopPrompt(chat, settings, contextPrompt, recentHistory) {
    const xml = settings.format === 'xml';
    const format = xml ? 'XML' : 'JSON';
    const itemCount = settings.itemCount || 8;
    const now = new Date();
    const categories = [
        ['recommend', '综合推荐', '当季热门商品、流行趋势、新品、促销和广告商品。'],
        ['food', '食堂', '外卖、主食、小吃、甜品、饮料、零食等。'],
        ['general', '百货', '日用品、礼物、数码产品、服饰等。'],
        ['guess', '猜你喜欢', `根据${chat.myName}的个人喜好、生活习惯、近期需求及聊天内容，提供个性化推荐。`],
        ['character_choice', `${chat.realName}想买？`, `模拟${chat.realName}最近浏览过或有购买意愿的商品，符合其人设、兴趣、消费习惯、近期经历和实际需求。`],
        ...(settings.customCategories || []).map(cat => [cat.id, cat.name, cat.prompt])
    ];
    const ids = categories.map(([id]) => id);
    const banner = { title: '冬日暖心特惠', desc: '热饮第二杯半价，暖意加倍', bgStart: '#FF9A9E', bgEnd: '#FECFEF' };
    const examples = [
        { name: '北海道厚乳拿铁', desc: '热饮 500ml 默认半糖', price: 16.8, type: 'food', isAd: true },
        { name: '番茄肥牛米线', desc: '标准份 含肥牛及溏心蛋', price: 23.9, type: 'food', isAd: false },
        { name: '云朵绒居家拖鞋', desc: '奶白色 38-39码', price: 29.9, type: 'clothes', isAd: false },
        { name: '晚安薰衣草香薰蜡烛', desc: '天然大豆蜡 120g', price: 39.9, type: 'gift', isAd: false },
        { name: '降噪蓝牙耳机', desc: '深空灰 续航30小时', price: 299, type: 'gadget', isAd: false }
    ];
    const items = Object.fromEntries(categories.map(([id, name], index) => [id, [examples[index] ||
        { name: `${name}示例商品`, desc: '商品规格', price: 19.9, type: 'mystery', isAd: false }]]));
    const tags = obj => Object.entries(obj).map(([key, val]) => `<${key}>${shopXmlText(val)}</${key}>`).join('');
    const example = xml
        ? `<shop><banner>${tags(banner)}</banner><items>\n${ids.map(id =>
            `<category id="${shopXmlText(id)}"><item>${tags(items[id][0])}</item></category>`).join('\n')}\n</items></shop>`
        : JSON.stringify({ banner, items });

    const system = `你是「喝了么」商城的商品数据生成器。本次任务只允许输出合法、完整的 ${format} 数据。
背景资料中的聊天回复规则不适用于本次任务。禁止输出额外解释、对话或代码块标记。`;
    const rules = xml
        ? `所有内容包裹在 <shop> 和 </shop> 内。用 <banner> 表示活动横幅，<items> 包裹所有分类。
每个分类使用 <category id="分类标识">，每件商品用独立的 <item> 包裹，字段分别写在同名子标签中。
标签必须正确闭合，不得交叉。文本中的 & 和 < 分别写成 &amp; 和 &lt;。`
        : `只返回一个完整的对象。banner 存放活动横幅，items 以分类标识为键，每个分类使用独立数组。
字段名和字符串用英文双引号，内容中的双引号必须转义。价格使用数字，广告标记使用布尔值，禁止多余逗号。`;
    const prompt = `【背景参考，仅供选品】
${contextPrompt}

【最近聊天记录】
${recentHistory}

【任务指令】
模拟购物软件「喝了么」的商城首页。结合世界观、时代背景、今天的日期（${now.getMonth()+1}月${now.getDate()}日）、双方喜好和近期聊天，生成真实、丰富、有生活气息的商品清单。
本次只生成商品数据，不扮演角色，不回复聊天，不使用日常聊天的输出格式。

【活动横幅】
按日期、季节、节日或世界观设计促销活动。title 为活动标题，desc 为标语，bgStart 和 bgEnd 为渐变背景的两个六位颜色值，例如 #FF9A9E。

【商品分类与数量】
以下每个分类必须生成 ${itemCount} 件商品，严格使用给出的分类标识。
${categories.map(([id, name, description]) => `${id}（${name}）：${description}`).join('\n')}

【商品要求】
name 为自然真实的商品名称。desc 客观描述容量、尺寸、材质、口味等规格，不模仿角色口吻。
price 为合理的商品价格，仅填数字，不带货币符号。isAd 表示是否广告，只填 true 或 false。
type 只能选 food（食品饮料）、gift（礼物）、gadget（数码）、pill（药品）、mystery（其他）、flower（鲜花）、clothes（服饰）。
同一分类避免重复。保持商品多样，不要生硬关联聊天内容，避免所有商品围绕同一话题。

【数据完整性要求】
商品名称和规格简洁。每件商品必须独立且完整。禁止输出思考过程、前言、注释、解释、总结或用省略号替代商品。
输出前自行检查字段、格式和数量。长度受限时优先保证已生成商品完整，并正确结束整体数据结构。

【${format} 输出规则】
${rules}
【结构示例】
仅示范结构，不照抄内容。实际每个分类生成 ${itemCount} 件商品。
${example}`;
    return { system, prompt, ids, itemCount };
}

// 先按完整结构读取，只有整份损坏时才按分类提取闭合的单件商品。
function readShopJson(text) {
    const start = text.indexOf('{');
    if (start === -1) return null;
    const source = text.slice(start);
    try {
        return JSON.parse(source.slice(0, source.lastIndexOf('}') + 1));
    } catch {
        const result = { items: Object.create(null) };
        // 每次从完整的商品对象重新开始，某条的引号未闭合也不会吞掉后面的商品。
        const itemsStart = /"items"\s*:\s*\{/.exec(source);
        if (!itemsStart) return null;
        const banner = source.slice(0, itemsStart.index).match(/"banner"\s*:\s*(\{(?:[^{}"]|"(?:\\.|[^"\\])*")*\})/);
        if (banner) {
            try { result.banner = JSON.parse(banner[1]); } catch { /* 横幅可省略 */ }
        }
        const body = source.slice(itemsStart.index + itemsStart[0].length);
        const fragments = /("(?:\\.|[^"\\])*")\s*:\s*\[|\{(?:[^{}"]|"(?:\\.|[^"\\])*")*\}|\]/g;
        let group = null;
        for (const [fragment, key] of body.matchAll(fragments)) {
            if (key) {
                try { group = result.items[JSON.parse(key)] = []; }
                catch { group = null; }
            } else if (fragment === ']') {
                group = null;
            } else if (group) {
                try { group.push(JSON.parse(fragment)); } catch { /* 跳过损坏的单件 */ }
            }
        }
        return result;
    }
}

function readShopXml(text) {
    const start = text.search(/<shop\s*>/);
    if (start === -1) return null;
    const source = text.slice(start);
    const parser = new DOMParser();
    function parse(fragment, expected) {
        const doc = parser.parseFromString(fragment, 'application/xml');
        return doc.documentElement.localName === expected && !doc.querySelector('parsererror') ? doc.documentElement : null;
    }
    const fields = node => node && Object.fromEntries(Array.from(node.children, child => [child.localName, child.textContent.trim()]));
    const items = Object.create(null);
    const end = source.indexOf('</shop>');
    const root = end < 0 ? null : parse(source.slice(0, end + 7), 'shop');
    if (root) {
        for (const category of root.querySelectorAll('items > category[id]')) {
            items[category.getAttribute('id')] = Array.from(category.querySelectorAll(':scope > item'), fields);
        }
        return { banner: fields(root.querySelector('banner')), items };
    }

    const banner = source.match(/<banner>[\s\S]*?<\/banner>/)?.[0];
    let group = null, itemStart = -1;
    for (const { 0: tag, index } of source.matchAll(/<category\b[^>]*>|<\/category>|<item\s*>|<\/item>/g)) {
        if (tag.startsWith('<category')) {
            const id = parse(tag + '</category>', 'category')?.getAttribute('id');
            group = id ? (items[id] = []) : null;
            itemStart = -1;
        } else if (tag === '</category>') {
            group = null;
        } else if (tag.startsWith('<item')) {
            itemStart = index;
        } else if (group && itemStart >= 0) {
            const node = parse(source.slice(itemStart, index + tag.length), 'item');
            if (node) group.push(fields(node));
            itemStart = -1;
        }
    }
    return { banner: banner && fields(parse(banner, 'banner')), items };
}

function normalizeShopItem(item) {
    const name = typeof item?.name === 'string' && item.name.trim();
    const price = typeof item?.price === 'string' ? item.price.trim() : item?.price;
    if (!name || (typeof price !== 'number' && !(typeof price === 'string' && /^\d+(?:\.\d+)?$/.test(price)))
        || !Number.isFinite(Number(price)) || Number(price) < 0) return null;
    return {
        name, price: Number(price),
        desc: typeof item.desc === 'string' ? item.desc.trim() : '',
        type: typeof item.type === 'string' && Object.hasOwn(ShopIcons, item.type) ? item.type : 'mystery',
        isAd: item.isAd === true || item.isAd === 'true'
    };
}

function parseShopResponse(content, format, ids, itemCount, previous) {
    const text = String(content || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
    const readers = format === 'xml' ? [readShopXml, readShopJson] : [readShopJson, readShopXml];
    for (const read of readers) {
        const result = read(text);
        if (!result?.items) continue;
        let count = 0, partial = false, reused = false;
        const entries = ids.map(id => {
            const raw = Object.hasOwn(result.items, id) ? result.items[id] : null;
            const valid = Array.isArray(raw) ? raw.map(normalizeShopItem).filter(Boolean).slice(0, itemCount) : [];
            count += valid.length;
            if (valid.length < itemCount) partial = true;
            if (!valid.length && Array.isArray(previous?.items?.[id])) {
                const old = previous.items[id].map(normalizeShopItem).filter(Boolean);
                if (old.length) {
                    reused = true;
                    return [id, old];
                }
            }
            return [id, valid];
        });
        if (!count) continue;
        const b = result.banner;
        const color = value => typeof value === 'string' && /^#[\da-f]{6}$/i.test(value) ? value : '';
        const banner = typeof b?.title === 'string' && b.title.trim() ? {
            title: b.title.trim(), desc: typeof b.desc === 'string' ? b.desc : '',
            bgStart: color(b.bgStart), bgEnd: color(b.bgEnd)
        } : null;
        return { data: { banner, items: Object.fromEntries(entries), lastUpdated: Date.now() }, count, partial, reused };
    }
    throw new Error('没有读到完整的商城商品');
}

async function fetchShopData(chat) {
    const settings = { ...getShopSettings(), customCategories: [...getCustomCategories()] };
    if (chat.memoryMode === 'vector' && typeof prepareVectorMemoryContext === 'function') {
        try {
            await prepareVectorMemoryContext(chat);
        } catch (error) {
            console.warn('[VectorMemory] shop context fallback:', error);
        }
    }

    const contextPrompt = generatePrivateSystemPrompt(chat);

    // 截取最近 100 条消息作为参考
    let historySlice = chat.history.slice(-100);
    historySlice = filterHistoryForAI(chat, historySlice);

    const recentHistory = historySlice.map(m => {
        return `${m.role === 'user' ? '我' : chat.realName}: ${m.content}`;
    }).join('\n');

    const { system, prompt, ids, itemCount } = buildShopPrompt(chat, settings, contextPrompt, recentHistory);

    // 调用 API
    const shopApiConfig = typeof getApiConfigForFeature === 'function' ? getApiConfigForFeature('shop', db.apiSettings, chat) : db.apiSettings;
    let { url, key, model, provider } = shopApiConfig;
    
    // 兼容 Gemini 和其他 OpenAI 格式接口
    let requestBody, endpoint, headers;

    if (provider === 'gemini') {
        endpoint = `${url}/v1beta/models/${model}:generateContent?key=${key}`;
        headers = { 'Content-Type': 'application/json' };
        requestBody = {
            contents: [{
                role: 'user',
                parts: [{ text: system + '\n\n' + prompt }]
            }],
            generationConfig: {
                temperature: 0.8
            }
        };
    } else {
        endpoint = `${url}/v1/chat/completions`;
        headers = {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${key}`
        };
        requestBody = {
            model: model,
            messages: [
                { role: "system", content: system },
                { role: "user", content: prompt }
            ],
            temperature: 0.8
        };
    }

    const content = await fetchAiResponse(shopApiConfig, requestBody, headers, endpoint, false, null, { path: '商店 › 刷新商品列表', chat });
    return parseShopResponse(content, settings.format, ids, itemCount, chat.shopData);
}

// 渲染内容
function renderShopContent() {
    const container = document.getElementById('shop-content-container');
    container.innerHTML = '';

    // 1. 渲染 Banner (仅在推荐页)
    if (shopState.currentTab === 'recommend' && shopState.banner) {
        const banner = document.createElement('div');
        banner.className = 'shop-banner';
        // 使用 AI 返回的颜色，或者默认渐变
        const bgStart = shopState.banner.bgStart || '#ff9a9e';
        const bgEnd = shopState.banner.bgEnd || '#fecfef';
        banner.style.background = `linear-gradient(135deg, ${bgStart} 0%, ${bgEnd} 100%)`;
        
        banner.innerHTML = `
            <div class="shop-banner-tag">限时活动</div>
            <div class="shop-banner-title">${shopXmlText(shopState.banner.title)}</div>
            <div class="shop-banner-desc">${shopXmlText(shopState.banner.desc || '')}</div>
            <div class="shop-banner-decoration">🎁</div>
        `;
        container.appendChild(banner);
    }

    // 2. 渲染网格
    const grid = document.createElement('div');
    grid.className = 'shop-grid';
    
    const items = shopState.items[shopState.currentTab] || [];
    
    if (items.length === 0) {
        container.innerHTML += `<div class="shop-empty-state"><p>该分类下暂无商品</p></div>`;
        return;
    }

    items.forEach(item => {
        const card = document.createElement('div');
        card.className = `shop-item-card ${item.isAd ? 'ad-item' : ''}`;
        
        // 图标匹配
        let svgIcon = ShopIcons[item.type] || ShopIcons.mystery;
        // 颜色随机微调
        const iconColor = item.isAd ? '#f1c40f' : 'var(--primary-color)';
        
        card.innerHTML = `
            <div class="shop-item-image-box">
                <div class="shop-item-svg" style="color: ${iconColor}; width: 64px; height: 64px;">${svgIcon}</div>
                ${item.isAd ? '<div class="shop-item-ad-badge">广告</div>' : ''}
            </div>
            <div class="shop-item-info">
                <div class="shop-item-name">${shopXmlText(item.name)}</div>
                <div class="shop-item-desc">${shopXmlText(item.desc || '')}</div>
                <div class="shop-item-footer">
                    <div class="shop-item-price">${shopXmlText(item.price)}</div>
                    <div class="shop-item-buy-btn">
                        <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M11 11V5h2v6h6v2h-6v6h-2v-6H5v-2z"></path></svg>
                    </div>
                </div>
            </div>
        `;
        
        card.querySelector('.shop-item-buy-btn').onclick = event => {
            event.stopPropagation();
            addToCart({ name: item.name, price: item.price, desc: item.desc || '' });
        };
        grid.appendChild(card);
    });

    container.appendChild(grid);
}

// 订单时间和消息编号随聊天记录保存。用它们生成固定的随机天数，双方下单均无需另存计时器。
function getShopExpressSchedule(message) {
    const orderedAt = Number(message.timestamp);
    if (!Number.isFinite(orderedAt) || orderedAt <= 0 || message.shopPaymentStatus === 'failed') return null;
    let seed = 2166136261;
    for (const ch of `${orderedAt}:${message.id || ''}`) {
        seed = Math.imul(seed ^ ch.charCodeAt(0), 16777619);
    }
    const days = 2 + ((seed ^ (seed >>> 16)) & 3);
    const date = new Date(orderedAt);
    if (!Number.isFinite(date.getTime())) return null;
    const localTime = (offset, hour) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset, hour).getTime();
    return { transit: localTime(1, 0), dispatch: localTime(days, 0), arrival: localTime(days, 16) };
}

function getShopExpressProgress(schedule, now = Date.now()) {
    const { transit, dispatch, arrival } = schedule;
    const date = new Date(arrival);
    const time = `${date.getMonth() + 1}月${date.getDate()}日 16:00`;
    if (now >= arrival) return { status: '已送达', detail: `${time} 送达` };
    const detail = `预计 ${time} 送达`;
    if (now >= dispatch) return { status: '正在派送', detail, next: arrival };
    if (now >= transit) return { status: '快递运输中', detail, next: dispatch };
    return { status: '商家备货中', detail, next: transit };
}

let returningFromShopDelivery = false;
function closeShopDeliveryModal(fromBack = false) {
    const modal = document.getElementById('shop-delivery-modal');
    if (!modal.classList.contains('visible')) return;
    modal.classList.remove('visible');
    for (const el of modal.parentElement.querySelectorAll('[data-shop-paused]')) {
        el.inert = false;
        delete el.dataset.shopPaused;
    }
    if (!fromBack && history.state?.ovoShopDelivery) {
        returningFromShopDelivery = true;
        window.addEventListener('popstate', () => { returningFromShopDelivery = false; }, { once: true });
        history.back();
    }
    document.querySelector('.cart-checkout-btn')?.focus({ preventScroll: true });
}

// 保留购物车的位置，取消结算时直接返回购物清单。
function openCartDeliveryModal() {
    const modal = document.getElementById('shop-delivery-modal');
    if (returningFromShopDelivery || modal.classList.contains('visible')) return;
    const title = document.getElementById('shop-delivery-item-name');
    
    const totalCount = shopState.cart.reduce((sum, i) => sum + i.quantity, 0);
    const totalPrice = shopState.cart.reduce((sum, i) => sum + (parseFloat(i.item.price) * i.quantity), 0);
    
    title.textContent = `结算 ${totalCount} 件商品 (合计 ¥${totalPrice.toFixed(2)})`;
    
    // 重置选择
    window.selectDeliveryOption('timed');
    const shopPayList = document.getElementById('shop-payment-methods');
    if (shopPayList) {
        const balance = typeof getPiggyBalance === 'function' ? getPiggyBalance() : 520;
        let html = '<label class="payment-method-item"><input type="radio" name="shop-pay-method" value="balance" checked><span class="pm-name">余额</span><span class="pm-balance">' + balance + '</span></label>';
        const received = (db.piggyBank && db.piggyBank.receivedFamilyCards) ? db.piggyBank.receivedFamilyCards.filter(c => c.status === 'active') : [];
        received.forEach(c => {
            const remaining = Math.max(0, c.limit - (c.usedAmount || 0));
            html += '<label class="payment-method-item"><input type="radio" name="shop-pay-method" value="' + c.id + '"><span class="pm-name">' + (c.fromCharName || '') + '的亲属卡</span><span class="pm-balance">剩余 ' + remaining + '</span></label>';
        });
        shopPayList.innerHTML = html;
    }
    for (const el of modal.parentElement.children) {
        if (el === modal || el.inert) continue;
        el.dataset.shopPaused = '';
        el.inert = true;
    }
    if (!history.state?.ovoShopDelivery) history.pushState({ ...history.state, ovoShopDelivery: true }, '');
    modal.classList.add('visible');
    modal.querySelector('.modal-window').scrollTop = 0;
    modal.querySelector('.delivery-option-card.active').focus({ preventScroll: true });
}

// 确认购买
async function confirmPurchase() {
    if (shopState.cart.length === 0) return;

    // 获取当前角色信息
    const chat = db.characters.find(c => c.id === currentChatId);
    if (!chat) return;
    const realName = chat.realName;
    const myName = chat.myName;

    // 获取选中的配送方式
    const activeOption = document.querySelector('.delivery-option-card.active');
    const deliveryType = activeOption ? activeOption.dataset.type : 'timed';
    
    let deliveryName = '30分钟后送达';
    if (deliveryType === 'instant') deliveryName = '即时送达';
    if (deliveryType === 'express') deliveryName = '快递配送';
    if (deliveryType === 'pay-for-me') deliveryName = '代付请求';
    
    if (deliveryType === 'pickup') {
        const code = document.getElementById('shop-pickup-code').value.trim();
        if (!code) {
            alert('请输入自提口令');
            return;
        }
        deliveryName = `自提口令: ${code}`;
    }
    
    // 计算总价
    const totalPrice = shopState.cart.reduce((sum, i) => sum + (parseFloat(i.item.price) * i.quantity), 0);

    // 生成商品列表字符串: 商品名x数量
    const itemsStr = shopState.cart.map(entry => `${entry.item.name} x${entry.quantity}`).join(', ');

    const shopPayRadio = document.querySelector('input[name="shop-pay-method"]:checked');
    const shopPayMethod = shopPayRadio ? shopPayRadio.value : 'balance';
    if (deliveryType !== 'pay-for-me') {
        if (shopPayMethod !== 'balance' && db.piggyBank && db.piggyBank.receivedFamilyCards) {
            const card = db.piggyBank.receivedFamilyCards.find(c => c.id === shopPayMethod);
            if (card && card.status === 'active') {
                const remaining = card.limit - (card.usedAmount || 0);
                if (remaining < totalPrice) {
                    if (typeof showToast === 'function') showToast('亲属卡额度不足');
                    return;
                }
            }
        }
        if (shopPayMethod === 'balance') {
            if (typeof getPiggyBalance === 'function' && getPiggyBalance() < totalPrice) {
                if (typeof showToast === 'function') showToast('存钱罐余额不足，无法下单');
                return;
            }
            if (typeof addPiggyTransaction === 'function') {
                addPiggyTransaction({
                    type: 'expense',
                    amount: totalPrice,
                    remark: '商城订单：' + itemsStr,
                    source: '商城',
                    charName: realName || ''
                });
            }
        } else if (db.piggyBank && db.piggyBank.receivedFamilyCards) {
            const card = db.piggyBank.receivedFamilyCards.find(c => c.id === shopPayMethod);
            if (card) {
                if (window.WalletSystem && typeof window.WalletSystem.chargeReceivedFamilyCard === 'function') {
                    const chargeResult = await window.WalletSystem.chargeReceivedFamilyCard(card.id, {
                        amount: totalPrice,
                        scene: '商城',
                        detail: `购买“${itemsStr}”`,
                        targetName: realName || ''
                    });
                    if (!chargeResult.ok) {
                        if (typeof showToast === 'function') showToast(chargeResult.reason || '亲属卡支付失败');
                        return;
                    }
                }
            }
        }
        if (window.WalletSystem && typeof window.WalletSystem.persist === 'function') await window.WalletSystem.persist();
    }

    // 格式生成
    let messageText = '';
    if (deliveryType === 'pay-for-me') {
        // 代付请求格式: [myName向realName发起了代付请求:总价|商品清单]
        messageText = `[${myName}向${realName}发起了代付请求:${totalPrice.toFixed(2)}|${itemsStr}]`;
    } else {
        // 普通订单格式: [myName为realName下单了：配送方式|总价|商品清单]
        messageText = `[${myName}为${realName}下单了：${deliveryName}|${totalPrice.toFixed(2)}|${itemsStr}]`;
    }

    // 清空购物车
    clearCart();

    // 关闭所有层级，发送消息
    closeShopDeliveryModal();
    switchScreen('chat-room-screen');
    
    // 调用 chat.js 的发送逻辑
    // --- 添加时间感知逻辑 ---
    if (!chat.history) chat.history = [];
    if (db.apiSettings?.timePerceptionEnabled && window.OvoChatTime.enabled(chat)) {
        const now = new Date();
        const lastMessageTime = chat.lastUserMessageTimestamp;
        if (lastMessageTime) {
            const timeGap = now.getTime() - lastMessageTime;
            const thirtyMinutes = 30 * 60 * 1000;

            if (timeGap > thirtyMinutes) {
                const displayContent = `[system-display:距离上次聊天已经过去 ${formatTimeGap(timeGap)}]`;
                const visualMessage = {
                    id: `msg_visual_timesense_${Date.now()}`,
                    role: 'system',
                    content: displayContent,
                    parts: [],
                    timestamp: now.getTime() - 2
                };

                if (currentChatType === 'group') {
                    visualMessage.senderId = 'user_me';
                }

                chat.history.push(visualMessage);
                addMessageBubble(visualMessage, currentChatId, currentChatType);
            }
        }
        chat.lastUserMessageTimestamp = now.getTime();
    }
    // ----------------------

    const input = document.getElementById('message-input');
    if (input) {
        input.value = messageText;
        document.getElementById('send-message-btn').click(); // 触发点击事件发送
    }
}

// 配送选项点击逻辑 (HTML 中 onclick 绑定)
window.selectDeliveryOption = function(type) {
    document.querySelectorAll('.delivery-option-card').forEach(el => {
        const selected = el.dataset.type === type;
        el.classList.toggle('active', selected);
        el.setAttribute('aria-pressed', String(selected));
    });

    const pickupInputContainer = document.getElementById('pickup-code-input-container');
    if (type === 'pickup') {
        pickupInputContainer.style.display = 'block';
    } else {
        pickupInputContainer.style.display = 'none';
    }
};

// 导出供 main.js 使用
window.setupShopSystem = function() {
    initShopSystem();
    window.addEventListener('pageshow', refreshShopExpressReceipts);
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden) refreshShopExpressReceipts();
    });
    // 绑定返回按钮
    const backBtn = document.querySelector('#shop-screen .back-btn');
    if (backBtn) {
        backBtn.onclick = () => {
            switchScreen('chat-room-screen');
        };
    }
    
    // 绑定弹窗关闭
    const modal = document.getElementById('shop-delivery-modal');
    document.getElementById('shop-delivery-cancel').onclick = () => closeShopDeliveryModal();
    modal.onclick = event => {
        if (event.target === modal) closeShopDeliveryModal();
    };
    modal.onkeydown = event => {
        if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            closeShopDeliveryModal();
        } else if (event.key === 'Tab') {
            const first = modal.querySelector('.delivery-option-card');
            const last = document.getElementById('shop-delivery-cancel');
            if (event.target === (event.shiftKey ? first : last)) {
                event.preventDefault();
                (event.shiftKey ? last : first).focus();
            }
        }
    };
    window.addEventListener('popstate', event => {
        if (!event.state?.ovoShopDelivery) closeShopDeliveryModal(true);
    });
};
