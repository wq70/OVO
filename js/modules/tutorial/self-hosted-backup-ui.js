(() => {
    'use strict';

    const backup = window.OVOSelfBackup;
    const format = window.OVOSelfBackupFormat;
    const EXPANDED_KEY = 'ovo_self_hosted_backup_expanded';
    let currentCard;
    const one = (root, selector) => root.querySelector(selector);
    const showError = error => showToast(error.message || '备份操作失败');
    const formatTime = timestamp => timestamp && Number.isFinite(timestamp)
        ? new Date(timestamp).toLocaleString() : '时间未知';
    const sizeText = formatBackupSize;

    function dialog(title, content, label, read, setup) {
        return new Promise(resolve => {
            const element = document.createElement('dialog');
            element.className = 'settings-dialog tutorial-data-dialog ovo-self-backup-dialog';
            element.setAttribute('aria-label', title);
            element.dataset.centeredSelectModal = '';
            element.innerHTML = [
                '<form class="settings-dialog-frame" autocomplete="off" novalidate>',
                '<header class="settings-dialog-header"><h2></h2></header>',
                content ? '<div class="settings-dialog-body ovo-backup-fields">' + content + '</div>' : '',
                '<p class="ovo-backup-detail ovo-backup-dialog-feedback" data-error role="alert" hidden></p>',
                '<p class="ovo-backup-detail ovo-backup-dialog-feedback" data-dialog-message role="status"></p>',
                '<footer class="settings-dialog-footer ovo-backup-actions">',
                '<button type="button" data-close class="btn btn-neutral">取消</button>',
                label ? '<button type="submit" class="btn btn-primary"></button>' : '',
                '</footer></form>'
            ].join('');
            one(element, 'h2').textContent = title;
            const submit = one(element, '[type="submit"]');
            const close = one(element, '[data-close]');
            if (submit) submit.textContent = label;
            else close.textContent = '关闭';
            const errorLine = one(element, '[data-error]');
            const error = message => {
                errorLine.textContent = message;
                errorLine.hidden = !message;
            };
            let result = null;
            let working = false;
            const accept = value => {
                result = value;
                element.close();
            };
            close.addEventListener('click', () => element.close());
            element.addEventListener('cancel', event => { if (working) event.preventDefault(); });
            element.addEventListener('close', () => {
                element.remove();
                resolve(result);
            }, { once: true });
            element.addEventListener('submit', async event => {
                event.preventDefault();
                if (!read || working) return;
                error('');
                working = true;
                submit.disabled = true;
                close.disabled = true;
                try {
                    accept(await read(element));
                } catch (failure) {
                    error(failure.message);
                } finally {
                    working = false;
                    submit.disabled = false;
                    close.disabled = false;
                }
            });
            document.body.appendChild(element);
            setup?.(element, error, accept);
            element.showModal();
        });
    }

    function closeOnBackdrop(element) {
        let pressedBackdrop = false;
        element.addEventListener('pointerdown', event => { pressedBackdrop = event.target === element; });
        element.addEventListener('click', event => {
            if (pressedBackdrop && event.target === element) element.close();
        });
    }

    const DEPLOY_TEXT = '请根据随附的部署包 README，将独立的 OVO 备份服务部署到现有服务器。'
        + '请使用持久化目录，配置 HTTPS，按 README 测试服务，再说明需要填回 OVO 的服务地址。'
        + '连接令牌由服务器初始化命令生成，请用 <连接令牌> 占位。';
    const deployUrl = 'ovo-backup-deployment.tar.gz';

    function dialogMessage(element, message) {
        one(element, '[data-dialog-message]').textContent = message;
    }

    async function copyWithFallback(element, text, announcement = '') {
        try {
            await navigator.clipboard.writeText(text);
            one(element, '[data-copy-fallback]').hidden = true;
            dialogMessage(element, announcement);
            return true;
        } catch (_) {
            dialogMessage(element, '');
            const fallback = one(element, '[data-copy-fallback]');
            fallback.value = text;
            fallback.hidden = false;
            fallback.select();
            return false;
        }
    }

    function deploymentCommand(command) {
        const text = command.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
        return `<div class="ovo-backup-command">
            <code>${text}</code><button type="button" class="btn btn-neutral" data-copy-command>复制命令</button>
        </div>`;
    }

    function deploymentGuide() {
        const nodeVersion = deploymentCommand('node -v');
        const setup = deploymentCommand('node setup.mjs');
        const start = deploymentCommand('npm start');
        const token = deploymentCommand("grep '^BACKUP_TOKEN=' .env");
        const packageAddress = new URL(deployUrl, document.baseURI);
        const downloadFromServer = packageAddress.protocol === 'https:'
            ? `<p>云服务器能访问当前 OVO 站点时，也可直接在远程终端下载部署包。</p>
                ${deploymentCommand(`curl -fL '${packageAddress.href.replaceAll("'", "'\\''")}' -o ${deployUrl}`)}`
            : '';
        const test = '<p>在「配置服务器」填好服务地址和令牌，地址无需加 <code>/api</code>。点「测试连接」，确认显示「连接成功」且存储可写，再点「保存连接」。</p>';
        const firstBackup = '<h4>做一次备份</h4><p>返回「自建服务器备份」，点「立即备份」，完成后打开「备份记录」，确认能看到最新一条。</p>';
        const httpsSetup = `<p class="ovo-backup-guide-note"><strong>注意</strong> 先在云平台控制台确认公网 IP 类型。以下域名配置适用于独立公网 IPv4。若使用 NAT 共享 IP，请按服务商的文档确认可用的公网端口和 HTTPS 接入方式。</p>
            <p>例如想使用 <code>backup.example.com</code>，就在 <code>example.com</code> 的 DNS 管理页新增一条 A 记录，主机名填 <code>backup</code>，值填云服务器的独立公网 IPv4。请换成自己的域名和 IP。</p>
            <p>已有 HTTPS 代理时，按包内 <code>README.md</code> 的示例添加站点，把请求转发到云服务器内部的 <code>127.0.0.1:8788</code>。代理要接受至少 2 MiB 的单次请求正文，并给校验和下载留足时间。</p>
            <p>使用 Caddy 时，先安装 Caddy，确认公网可访问这台主机的 80 和 443 端口，且端口未被其他服务占用。把下面命令中的 <code>backup.example.com</code> 换成自己的域名，在云服务器的另一个终端运行。保持 Caddy 运行，成功后就可在 OVO 填 <code>https://</code> 加上该域名。<a href="https://caddyserver.com/docs/quick-starts/https" target="_blank" rel="noopener noreferrer">Caddy HTTPS 指南</a></p>
            ${deploymentCommand('caddy reverse-proxy --from backup.example.com --to 127.0.0.1:8788')}`;
        return dialog('部署说明', `
            <article class="ovo-backup-guide">
                <section class="ovo-backup-guide-notes">
                    <h3>部署前先看</h3>
                    <ul>
                        <li>备份服务在云服务器上运行，备份数据也存在那里。用电脑、手机或平板登录同一台云服务器，部署步骤相同。</li>
                        <li>已有 OVO 备份服务的 HTTPS 地址和令牌，可以直接回「配置服务器」填写并测试。只有云服务器的公网 IP 或远程登录地址时，先按下面的步骤部署备份服务。</li>
                        <li>使用前确认存储可写，重启后能保留文件。主机休眠或服务停止时，备份会暂时连不上。升级时保留原数据目录或数据卷。</li>
                        <li><code>BACKUP_TOKEN</code> 是连接密码。妥善保管，避免放进聊天、截图或代码仓库。请人协助时，可用「复制部署说明」附上原始部署包。</li>
                        <li>直接上传的备份在服务器上可读。若使用加密备份，请另外保管密码或密钥文件，恢复时需要使用。</li>
                    </ul>
                </section>
                <p><a href="${deployUrl}" download>下载部署包</a>。已有 Linux 云服务器可从下方推荐路线开始。已装 Docker Compose，或使用托管容器平台，可展开对应路线。</p>

                <details class="ovo-backup-guide-route" open>
                    <summary>已有 Linux 云服务器 · 推荐</summary>
                    <ol>
                        <li>
                            <h4>远程登录云服务器</h4>
                            <p class="ovo-backup-guide-note"><strong>注意</strong> 下文的命令都在云服务器的远程终端里运行。打开终端后，每次粘贴一条命令并按回车。</p>
                            <p>登录云平台控制台，打开所用云服务器的管理页，查找「远程连接」或「网页终端」入口，具体名称以控制台为准。提供网页终端时，电脑、手机和平板都可用浏览器打开。也可以用 SSH 客户端，填写管理页提供的登录地址、端口和用户名。</p>
                        </li>
                        <li>
                            <h4>上传并解压部署包</h4>
                            <p class="ovo-backup-guide-note"><strong>注意</strong> 先在远程终端进入一个可写的目录，确保压缩包上传或下载到这个目录。</p>
                            <p>可用服务器管理面板的文件上传功能，或用 SFTP 客户端把电脑、手机或平板上下载的原始部署包传到云服务器。SFTP 连接可使用云服务商提供的 SSH 登录信息。</p>
                            ${downloadFromServer}
                            <p>压缩包到达服务器后，解压并进入 <code>ovo-backup</code>。包内 <code>README.md</code> 的「直接运行或部署到容器平台」一节对应以下步骤。</p>
                            ${deploymentCommand('tar -xzf ovo-backup-deployment.tar.gz')}
                            ${deploymentCommand('cd ovo-backup')}
                        </li>
                        <li>
                            <h4>检查 Node.js 并生成令牌</h4>
                            <p class="ovo-backup-guide-note"><strong>注意</strong> 令牌只在可信的终端查看和保存。</p>
                            <p>运行第一条命令确认云服务器的 Node.js 版本为 22 或更高。找不到命令或版本太旧时，按服务器系统的安装说明操作。<a href="https://nodejs.org/en/download" target="_blank" rel="noopener noreferrer">Node.js 官方安装说明</a></p>
                            ${nodeVersion}
                            <p>运行下面两条命令生成并查看 <code>.env</code>。保存 <code>BACKUP_TOKEN=</code> 等号后面的值，稍后填回 OVO。</p>
                            ${setup}
                            ${token}
                        </li>
                        <li>
                            <h4>启动并保持服务运行</h4>
                            <p class="ovo-backup-guide-note"><strong>注意</strong> 这条命令在前台运行。长期运行可按主机说明交给进程管理器，服务的工作目录设为 <code>ovo-backup</code>，保留其 <code>data</code> 目录。</p>
                            <p>看到「OVO 备份服务已启动」后，配置访问地址。</p>
                            ${start}
                        </li>
                        <li>
                            <h4>配置 HTTPS 服务地址</h4>
                            ${httpsSetup}
                        </li>
                        <li>
                            <h4>测试并保存连接</h4>
                            <p>在电脑、手机或平板上打开 OVO。服务地址填第五步配置的 HTTPS 地址，连接令牌填第三步保存的 <code>BACKUP_TOKEN</code>。云平台提供的登录地址和账号用于第一步的远程连接。</p>
                            ${test}
                        </li>
                        <li>
                            ${firstBackup}
                        </li>
                    </ol>
                </details>

                <details class="ovo-backup-guide-route">
                    <summary>云服务器已装 Docker Compose</summary>
                    <ol>
                        <li>
                            <h4>确认 Docker Compose 可以使用</h4>
                            <p class="ovo-backup-guide-note"><strong>注意</strong> 在云服务器的远程终端运行命令。</p>
                            <p>按推荐路线的第一步登录云服务器，再检查 Docker Compose 版本。<a href="https://docs.docker.com/compose/install/" target="_blank" rel="noopener noreferrer">Docker Compose 安装说明</a></p>
                            ${deploymentCommand('docker compose version')}
                        </li>
                        <li>
                            <h4>把包传到主机</h4>
                            <p class="ovo-backup-guide-note"><strong>注意</strong> 在可写的位置保存部署包，先在终端进入压缩包所在目录。</p>
                            <p>按推荐路线的第二步传输部署包。解压并进入目录，确认包内有 <code>compose.yaml</code>，可对照 <code>README.md</code> 的 Docker Compose 章节。</p>
                            ${deploymentCommand('tar -xzf ovo-backup-deployment.tar.gz')}
                            ${deploymentCommand('cd ovo-backup')}
                        </li>
                        <li>
                            <h4>生成并保存令牌</h4>
                            <p class="ovo-backup-guide-note"><strong>注意</strong> 两种生成方式选一种。查看令牌时避免共享屏幕。</p>
                            <p>主机装有 Node.js 22 或更高版本时，运行第一条命令。只有 Docker 时，运行第二条命令。然后运行第三条查看 <code>BACKUP_TOKEN=</code> 等号后面的值。</p>
                            ${setup}
                            ${deploymentCommand('docker run --rm --user "$(id -u):$(id -g)" -v "$PWD:/app" -w /app node:24-alpine node setup.mjs')}
                            ${token}
                        </li>
                        <li>
                            <h4>启动容器</h4>
                            <p class="ovo-backup-guide-note"><strong>注意</strong> 备份保存在 <code>backup-data</code> 卷。重建时保留这个卷，删除卷会丢失备份。</p>
                            <p>先启动，再运行第二条命令确认容器正在运行。</p>
                            ${deploymentCommand('docker compose up -d --build')}
                            ${deploymentCommand('docker compose ps')}
                        </li>
                        <li>
                            <h4>配置 HTTPS</h4>
                            ${httpsSetup}
                        </li>
                        <li>
                            <h4>测试并保存连接</h4>
                            <p>地址填第五步的 HTTPS 地址，令牌填第三步保存的值。</p>
                            ${test}
                        </li>
                        <li>
                            ${firstBackup}
                        </li>
                    </ol>
                </details>

                <details class="ovo-backup-guide-route">
                    <summary>使用托管容器平台</summary>
                    <ol>
                        <li>
                            <h4>准备托管容器平台</h4>
                            <p class="ovo-backup-guide-note"><strong>注意</strong> 先确认平台支持容器和持久存储。普通的静态网页托管只适合放 OVO 网页。</p>
                            <p>在电脑、手机或平板的浏览器中登录托管平台，确认它能用 Dockerfile 构建、设置密钥、挂载持久卷、提供 HTTPS，且服务可持续运行。</p>
                        </li>
                        <li>
                            <h4>准备部署包里的文件</h4>
                            <p class="ovo-backup-guide-note"><strong>注意</strong> 上传内容只包含原始部署文件，密钥在平台里单独设置。</p>
                            <p>下载后用设备的文件管理或解压工具打开，找到 <code>ovo-backup</code> 文件夹和其中的 <code>Dockerfile</code>。平台支持上传时上传解压后的项目。平台只支持从代码仓库构建时，把这个目录的内容放入私有仓库，再把仓库连到平台。</p>
                        </li>
                        <li>
                            <h4>新建容器服务</h4>
                            <p>在平台控制台创建容器或 Web 服务，选择使用 <code>Dockerfile</code> 构建。构建目录选 <code>Dockerfile</code> 所在目录，容器目标端口设为 <code>8788</code>。</p>
                        </li>
                        <li>
                            <h4>生成和填写连接令牌</h4>
                            <p class="ovo-backup-guide-note"><strong>注意</strong> 把令牌填进平台的密钥或环境变量页面，避免放到仓库、部署日志或群聊。</p>
                            <p>用可信的密码管理器生成一串 43 位随机字母和数字，保存为 <code>BACKUP_TOKEN</code>。手边有装了 Node.js 的终端时，也可复制下面的命令生成。之后在 OVO 使用同一个值。</p>
                            ${deploymentCommand('node -e "console.log(require(\'node:crypto\').randomBytes(32).toString(\'base64url\'))"')}
                        </li>
                        <li>
                            <h4>挂载存储并部署</h4>
                            <p class="ovo-backup-guide-note"><strong>注意</strong> 持久卷挂载到 <code>/data</code>，并让容器内的 <code>node</code> 用户可写。临时磁盘会随重建丢失数据。</p>
                            <p>保存设置并点部署，等平台显示运行成功。记下平台给出的完整 HTTPS 地址，保留数据卷供以后重启和升级使用。</p>
                        </li>
                        <li>
                            <h4>回到手机、平板或电脑上的 OVO</h4>
                            <p>填写第五步的 HTTPS 地址和第四步的令牌。测试失败时，回平台检查服务状态、<code>8788</code> 端口映射和数据卷写入权限。</p>
                            ${test}
                        </li>
                        <li>
                            ${firstBackup}
                        </li>
                    </ol>
                </details>
                <textarea data-copy-fallback rows="3" readonly aria-label="手动复制命令" hidden></textarea>
            </article>`, null, null, element => {
            const heading = one(element, 'h2');
            heading.tabIndex = -1;
            heading.autofocus = true;

            const fallback = one(element, '[data-copy-fallback]');
            one(element, '.ovo-backup-guide').addEventListener('click', async event => {
                const button = event.target.closest('[data-copy-command]');
                if (!button) return;
                const command = button.parentElement;
                fallback.hidden = true;
                command.append(fallback);
                await copyWithFallback(element, one(command, 'code').textContent, '命令已复制');
                if (!fallback.hidden) dialogMessage(element, '请长按命令手动复制');
            });

            closeOnBackdrop(element);
        });
    }

    function connectionDialog() {
        const saved = backup.config();
        const content = [
            '<div class="ovo-backup-links"><a data-package download>下载部署包</a>',
            '<button class="btn btn-neutral" type="button" data-deploy-guide aria-haspopup="dialog">查看部署说明</button>',
            '<button class="btn btn-neutral" type="button" data-copy aria-haspopup="dialog">复制部署说明</button></div>',
            '<label>服务地址<input data-address type="url" placeholder="https://backup.example.com" spellcheck="false" autocapitalize="off"></label>',
            '<label>连接令牌<input data-token type="password" placeholder="部署时生成的令牌" autocomplete="off" spellcheck="false" autocapitalize="off"></label>',
            '<div class="ovo-backup-actions"><button class="btn btn-neutral" type="button" data-test>测试连接</button>',
            saved.address ? '<button class="btn btn-neutral" type="button" data-disconnect>移除连接</button>' : '',
            '</div><p class="ovo-backup-detail" data-test-result role="status" hidden></p>',
            '<textarea data-copy-fallback rows="4" readonly aria-label="部署说明" hidden></textarea>'
        ].join('');
        return dialog('配置服务器', content, '保存连接', async element => {
            const address = one(element, '[data-address]').value;
            const token = one(element, '[data-token]').value;
            await backup.saveConnection(address, token);
            return true;
        }, (element, error, accept) => {
            const address = one(element, '[data-address]');
            const token = one(element, '[data-token]');
            address.value = saved.address || '';
            token.value = saved.token || '';
            one(element, '[data-package]').href = new URL(deployUrl, document.baseURI).href;
            const guide = one(element, '[data-deploy-guide]');
            guide.addEventListener('click', async () => {
                await deploymentGuide();
                guide.focus({ preventScroll: true });
            });
            const copy = one(element, '[data-copy]');
            let copying = false;
            copy.addEventListener('click', async () => {
                if (copying) return;
                copying = true;
                try {
                    if (await copyWithFallback(element, DEPLOY_TEXT) && element.open) {
                        copy.focus({ preventScroll: true });
                        dialog('部署说明已复制', '', null, null, closeOnBackdrop);
                    }
                } finally {
                    copying = false;
                }
            });
            const test = one(element, '[data-test]');
            test.addEventListener('click', async () => {
                test.disabled = true;
                const line = one(element, '[data-test-result]');
                line.hidden = false;
                line.textContent = '正在检查…';
                try {
                    const { result } = await backup.ping(address.value, token.value);
                    line.textContent = result.writable ? '连接成功 · 存储可写 · 可用 ' + sizeText(result.availableBytes)
                        : '已连通 · 存储目录不可写';
                } catch (failure) {
                    line.textContent = failure.message;
                } finally {
                    test.disabled = false;
                }
            });
            one(element, '[data-disconnect]')?.addEventListener('click', async event => {
                event.currentTarget.disabled = true;
                try {
                    await backup.disconnect();
                    accept(true);
                } catch (failure) {
                    error(failure.message);
                    const button = one(element, '[data-disconnect]');
                    button.disabled = false;
                }
            });
        });
    }

    const modeOptions = Object.entries(format.MODES)
        .map(([value, name]) => '<option value="' + value + '">' + name + '</option>').join('');
    const credentialFields = [
        '<div class="ovo-backup-fields" data-password hidden>',
        '<label>备份密码<input type="password" data-password-value autocomplete="new-password"></label>',
        '<label data-repeat>确认备份密码<input type="password" data-password-repeat autocomplete="new-password"></label></div>',
        '<div class="ovo-backup-fields" data-key hidden>',
        '<label>选择密钥文件<input type="file" data-key-file accept=".ovokey,application/json"></label>',
        '<button class="btn btn-neutral" type="button" data-new-key>生成并下载密钥文件</button>',
        '<a data-key-link download="OVO-备份密钥.ovokey" hidden>下载刚生成的密钥文件</a>',
        '<small class="ovo-backup-detail" data-key-state role="status"></small></div>',
        '<p class="ovo-backup-detail" data-plain hidden>使用 HTTPS 传输。服务器上保存的备份文件可直接读取。</p>'
    ].join('');

    function credentials(element, mode, { preset = false, restore = false } = {}) {
        const password = one(element, '[data-password]');
        const key = one(element, '[data-key]');
        const plaintext = one(element, '[data-plain]');
        const file = one(element, '[data-key-file]');
        const generatedLink = one(element, '[data-key-link]');
        const status = one(element, '[data-key-state]');
        const newKey = one(element, '[data-new-key]');
        let generated;
        let objectUrl;
        let downloaded = false;
        function clearKey() {
            if (objectUrl) URL.revokeObjectURL(objectUrl);
            objectUrl = null;
            generatedLink.hidden = true;
            generatedLink.removeAttribute('href');
            generated = null;
            downloaded = false;
            status.textContent = '';
        }
        element.addEventListener('close', clearKey, { once: true });
        file.addEventListener('change', clearKey);
        newKey.hidden = restore;
        newKey.addEventListener('click', async () => {
            newKey.disabled = true;
            try {
                clearKey();
                const keyData = await format.generateKey();
                if (!element.open) return;
                file.value = '';
                generated = keyData.secret;
                objectUrl = URL.createObjectURL(keyData.file);
                generatedLink.href = objectUrl;
                generatedLink.hidden = false;
                generatedLink.click();
            } catch (failure) {
                status.textContent = failure.message;
            } finally {
                newKey.disabled = false;
            }
        });
        generatedLink.addEventListener('click', () => {
            downloaded = true;
            status.textContent = '已发起密钥文件下载';
        });
        one(element, '[data-repeat]').hidden = restore;
        function update() {
            const selection = mode();
            password.hidden = selection !== 'password';
            key.hidden = selection !== 'key';
            plaintext.hidden = selection !== 'plain' || restore;
        }
        async function read() {
            if (mode() === 'password') {
                const value = one(element, '[data-password-value]').value;
                if (!value && preset) return null;
                if (!restore && value !== one(element, '[data-password-repeat]').value) throw new Error('两次输入的密码不一致');
                return format.importPassword(value);
            }
            if (mode() === 'key') {
                if (generated && downloaded) return generated;
                if (file.files[0]) return format.readKeyFile(file.files[0]);
                if (!preset) throw new Error('请选择或生成备份密钥文件');
            }
            return null;
        }
        update();
        return { update, read };
    }

    async function backupDialog() {
        let fields;
        const content = '<label>本次上传方式<select data-mode><option value="">请选择</option>'
            + modeOptions + '</select></label>' + credentialFields;
        const selection = await dialog('完整备份', content, '开始上传', async element => {
            const mode = one(element, '[data-mode]').value;
            if (!mode) throw new Error('请选择本次上传方式');
            return { mode, secret: await fields.read() };
        }, element => {
            const select = one(element, '[data-mode]');
            fields = credentials(element, () => select.value);
            select.addEventListener('change', fields.update);
        });
        if (selection) await backup.backup(selection.mode, selection.secret);
    }

    function autoDialog() {
        const settings = backup.config();
        const delay = backup.offlineDelay;
        let fields;
        const content = [
            '<label class="ovo-backup-inline ovo-backup-switch"><span>启用自动备份</span>',
            '<input type="checkbox" role="switch" data-enabled><span class="ovo-backup-switch-track" aria-hidden="true"></span></label>',
            '<label class="ovo-backup-inline ovo-backup-switch"><span>离线后额外备份</span>',
            '<input type="checkbox" role="switch" data-offline><span class="ovo-backup-switch-track" aria-hidden="true"></span></label>',
            '<div class="ovo-backup-fields ovo-backup-offline-fields" data-offline-fields hidden>',
            '<label>停止联络后等待<select data-offline-delay><option value="default">' + delay.defaultSeconds + ' 秒（默认）</option>',
            '<option value="custom">自定义</option></select></label>',
            '<label data-custom-offline-delay hidden>自定义等待时间（秒）<input type="number" data-offline-seconds inputmode="numeric" step="1"',
            ' min="' + delay.minSeconds + '" max="' + delay.maxSeconds + '"></label>',
            '<small class="ovo-backup-detail">网页打开时同步数据。<span data-offline-hint></span>服务器会保存最新已同步的数据。锁屏或断网也可能触发。</small></div>',
            '<div class="ovo-backup-fields" data-auto-fields>',
            '<label data-frequency>备份频率<select data-hours>',
            backup.intervals.map(hours => '<option value="' + hours + '">每 ' + hours + ' 小时</option>').join(''),
            '<option value="custom">自定义</option></select></label>',
            '<label data-custom-frequency hidden>自定义间隔（小时）<input type="number" data-custom-hours inputmode="numeric" step="1"',
            ' min="' + BACKUP_INTERVAL.minHours + '" max="' + BACKUP_INTERVAL.maxHours + '"></label>',
            '<label>上传方式<select data-mode>' + modeOptions + '</select></label>',
            '<label data-unlock-policy>解锁方式<select data-remember>',
            '<option value="session">每次打开后解锁</option><option value="remember">在此设备记住解锁凭据</option>',
            '</select></label>',
            credentialFields,
            '<small class="ovo-backup-detail" data-auto-hint>到期后在 OVO 打开、回到前台或恢复网络时运行。</small></div>',
            '<label>服务器历史保留<select data-retention><option value="all">全部保留</option>',
            '<option value="count">保留此设备最近几份</option><option value="days">保留此设备最近几天</option></select></label>',
            '<label data-limit-wrap hidden>保留数量或天数<input type="number" min="1" max="3650" data-limit></label>'
        ].join('');
        return dialog('备份设置', content, '保存设置', async element => {
            const enabled = one(element, '[data-enabled]').checked;
            const offline = one(element, '[data-offline]').checked;
            const mode = one(element, '[data-mode]').value;
            const remember = one(element, '[data-remember]').value === 'remember' && mode !== 'plain';
            const frequency = one(element, '[data-hours]').value;
            const customHours = enabled ? frequency === 'custom' : !!settings.auto.customHours;
            const hours = enabled ? (customHours ? one(element, '[data-custom-hours]').valueAsNumber : Number(frequency))
                : settings.auto.hours;
            if (!BACKUP_INTERVAL.isValid(hours)) throw new Error(BACKUP_INTERVAL.inputHint);
            let offlineSeconds = settings.auto.offlineSeconds;
            if (offline) {
                offlineSeconds = one(element, '[data-offline-delay]').value === 'custom'
                    ? one(element, '[data-offline-seconds]').valueAsNumber : null;
                if (offlineSeconds !== null && !delay.isValid(offlineSeconds)) throw new Error(delay.inputHint);
            }
            const type = one(element, '[data-retention]').value;
            const value = Number(one(element, '[data-limit]').value);
            const secret = enabled || offline ? await fields.read() : null;
            await backup.savePolicy({ enabled, offline, offlineSeconds, hours, customHours, mode, remember }, { type, value }, secret);
            return true;
        }, element => {
            const enabled = one(element, '[data-enabled]');
            const offline = one(element, '[data-offline]');
            const offlineDelay = one(element, '[data-offline-delay]');
            const offlineSeconds = one(element, '[data-offline-seconds]');
            const offlineHint = one(element, '[data-offline-hint]');
            const mode = one(element, '[data-mode]');
            const retention = one(element, '[data-retention]');
            const frequency = one(element, '[data-hours]');
            enabled.checked = settings.auto.enabled;
            offline.checked = !!settings.auto.offlineSession;
            offlineDelay.value = settings.auto.offlineSeconds == null ? 'default' : 'custom';
            offlineSeconds.value = settings.auto.offlineSeconds ?? '';
            mode.value = settings.auto.mode;
            retention.value = settings.retention.type;
            frequency.value = settings.auto.customHours || !backup.intervals.includes(settings.auto.hours)
                ? 'custom' : String(settings.auto.hours);
            one(element, '[data-custom-hours]').value = settings.auto.hours;
            one(element, '[data-remember]').value = settings.auto.remember ? 'remember' : 'session';
            one(element, '[data-limit]').value = settings.retention.value || 10;
            fields = credentials(element, () => mode.value, { preset: true });
            const updateOfflineHint = () => {
                const seconds = offlineDelay.value === 'custom' ? offlineSeconds.valueAsNumber : delay.defaultSeconds;
                offlineHint.textContent = delay.isValid(seconds) ? '停止联络约 ' + seconds + ' 秒后，' : '达到设置的等待时间后，';
            };
            const update = () => {
                one(element, '[data-auto-fields]').hidden = !enabled.checked && !offline.checked;
                one(element, '[data-frequency]').hidden = !enabled.checked;
                one(element, '[data-custom-frequency]').hidden = !enabled.checked || frequency.value !== 'custom';
                one(element, '[data-auto-hint]').hidden = !enabled.checked;
                one(element, '[data-offline-fields]').hidden = !offline.checked;
                one(element, '[data-custom-offline-delay]').hidden = offlineDelay.value !== 'custom';
                updateOfflineHint();
                one(element, '[data-unlock-policy]').hidden = mode.value === 'plain';
                one(element, '[data-limit-wrap]').hidden = retention.value === 'all';
                fields.update();
            };
            element.addEventListener('change', update);
            offlineSeconds.addEventListener('input', updateOfflineHint);
            update();
        });
    }

    async function unlockDialog() {
        const settings = backup.config();
        let fields;
        const secret = await dialog('解锁自动备份', credentialFields, '解锁', async () => fields.read(),
            element => { fields = credentials(element, () => settings.auto.mode, { restore: true }); });
        if (secret) await backup.unlockAuto(secret);
    }

    async function statusDialog() {
        const content = '<p data-summary role="status" class="ovo-backup-detail">正在检查…</p><div data-info></div>'
            + '<div class="ovo-backup-actions"><button type="button" class="btn btn-neutral" data-copy disabled>复制诊断</button></div>'
            + '<textarea data-copy-fallback rows="4" readonly aria-label="诊断信息" hidden></textarea>';
        await dialog('服务器状态', content,
            null, null, element => {
                const copy = one(element, '[data-copy]');
                let diagnostic = '';
                copy.addEventListener('click', () => copyWithFallback(element, diagnostic, '诊断信息已复制'));
                void backup.check().then(received => {
                    const lines = [received.writable ? '已连通 · 存储可写' : '已连通 · 存储目录不可写',
                        '备份份数 · ' + received.count, '备份占用 · ' + sizeText(received.usedBytes),
                        '可用空间 · ' + sizeText(received.availableBytes), '单份上限 · ' + sizeText(received.maxSize),
                        '最近写入 · ' + (received.lastSavedAt ? formatTime(received.lastSavedAt) : '暂无')];
                    const target = one(element, '[data-summary]');
                    target.textContent = lines[0];
                    diagnostic = lines.join('\n');
                    for (const text of lines.slice(1)) {
                        const row = document.createElement('p');
                        row.textContent = text;
                        one(element, '[data-info]').append(row);
                    }
                }).catch(error => {
                    diagnostic = '连接检查失败 · ' + error.message;
                    one(element, '[data-summary]').textContent = error.message;
                }).finally(() => { copy.disabled = false; });
            });
    }

    function recordText(record) {
        return formatTime(record.createdAt) + ' · ' + sizeText(record.size) + ' · '
            + (format.MODES[record.mode] || '未知加密方式');
    }

    function confirmAction(title, text, label) {
        return dialog(title, '<p data-text></p>', label, () => true,
            element => { one(element, '[data-text]').textContent = text; });
    }

    async function historyDialog() {
        const decision = await dialog('备份记录', [
            '<label>设备<select data-devices><option value="">所有设备</option></select></label>',
            '<div class="ovo-backup-history" data-records><p>正在读取…</p></div>'
        ].join(''), null, null, (element, error, accept) => {
            const target = one(element, '[data-records]');
            const select = one(element, '[data-devices]');
            const deviceName = id => id === backup.config().device ? '此设备' : '设备 ' + id.slice(0, 6);
            const deviceLabel = record => deviceName(record.device) + (record.trigger === 'offline' ? ' · 离线备份' : '')
                + (record.pinned ? ' · 已标记保留' : '');
            let records = [];
            function render() {
                const matching = records.filter(record => !select.value || record.device === select.value);
                target.replaceChildren();
                if (!matching.length) {
                    target.textContent = '暂无完整备份';
                    return;
                }
                for (const record of matching) {
                    const row = document.createElement('article');
                    row.className = 'ovo-backup-record';
                    const title = document.createElement('strong');
                    title.textContent = recordText(record);
                    const device = document.createElement('small');
                    device.textContent = deviceLabel(record);
                    const actions = document.createElement('div');
                    actions.className = 'ovo-backup-actions';
                    for (const [action, text] of [['restore', '恢复'], ['download', '下载'], ['pin', record.pinned ? '取消保留' : '标记保留'], ['delete', '删除']]) {
                        const button = document.createElement('button');
                        button.type = 'button';
                        button.className = 'btn btn-neutral';
                        button.dataset.action = action;
                        button.textContent = text;
                        button.addEventListener('click', async () => {
                            if (action === 'restore' || action === 'download') return accept({ action, record });
                            if (action === 'delete') {
                                button.focus({ preventScroll: true });
                                if (!await confirmAction('删除服务器备份', recordText(record), '删除备份')) return;
                            }
                            button.disabled = true;
                            error('');
                            dialogMessage(element, '');
                            try {
                                if (action === 'delete') {
                                    await backup.changeRecord(record.id, 'DELETE');
                                    records = records.filter(item => item.id !== record.id);
                                    const neighbor = row.nextElementSibling || row.previousElementSibling;
                                    row.remove();
                                    if (!target.childElementCount) target.textContent = '暂无完整备份';
                                    (neighbor?.querySelector('[data-action="delete"]') || select).focus({ preventScroll: true });
                                    dialogMessage(element, '服务器备份已删除');
                                    backup.announce({ message: '服务器备份已删除' });
                                } else {
                                    const updated = await backup.changeRecord(record.id, 'PATCH', { pinned: !record.pinned });
                                    Object.assign(record, updated);
                                    button.textContent = record.pinned ? '取消保留' : '标记保留';
                                    device.textContent = deviceLabel(record);
                                }
                            } catch (failure) {
                                error(failure.message);
                            } finally {
                                button.disabled = false;
                            }
                        });
                        actions.append(button);
                    }
                    row.append(title, device, actions);
                    target.append(row);
                }
            }
            select.addEventListener('change', render);
            void backup.list().then(items => {
                records = items;
                const devices = [...new Set(records.map(record => record.device))];
                for (const device of devices) {
                    select.add(new Option(deviceName(device), device));
                }
                render();
            }).catch(failure => {
                target.textContent = '读取失败';
                error(failure.message);
            });
        });
        if (!decision) return;
        const { action, record } = decision;
        if (action === 'restore') return restoreRecord(record);
        if (action === 'download') {
            return backup.run(async ({ controller }) => {
                backup.announce({ cancellable: true });
                const file = await backup.download(record, controller.signal);
                backup.announce({ cancellable: false });
                if (await backup.saveLocal(file, record.createdAt)) backup.announce({ message: '备份文件已交给系统保存' });
            });
        }
    }

    async function restoreWithinRun(file, active, record) {
        const signal = active.controller.signal;
        const details = await format.hasMagic(file) ? await format.readHeader(file) : null;
        if (record && (!details || details.header.mode !== record.mode || details.header.createdAt !== record.createdAt)) {
            throw new Error('备份记录与下载的文件不一致');
        }
        let parsed;
        if (details && details.header.mode !== 'plain') {
            let fields;
            backup.announce({ cancellable: false, message: '备份等待解锁' });
            parsed = await dialog('解锁备份', credentialFields, '读取备份', async () => {
                return backup.readRestore(file, details, await fields.read(), signal);
            }, element => {
                fields = credentials(element, () => details.header.mode, { restore: true });
            });
        } else {
            parsed = await backup.readRestore(file, details, null, signal);
        }
        if (!parsed) {
            backup.announce({ message: '已取消恢复' });
            return;
        }
        backup.announce({ message: '已校验 · 等待确认恢复', cancellable: false });
        const confirmed = await dialog('恢复完整备份', [
            '<p data-summary></p><p>恢复将覆盖本机的聊天和应用数据。</p>',
            '<label class="ovo-backup-inline"><input type="checkbox" data-save-current>恢复前下载本机完整备份（未加密）</label>'
        ].join(''), '确认恢复', element => ({ save: one(element, '[data-save-current]').checked }),
        element => {
            const count = parsed.validation?.footer.processedMessages;
            one(element, '[data-summary]').textContent = formatTime(parsed.createdAt)
                + (Number.isInteger(count) ? ' · ' + count + ' 条聊天消息' : '') + ' · ' + sizeText(file.size)
                + (details ? ' · ' + format.MODES[details.header.mode] : '');
        });
        if (!confirmed) return backup.announce({ message: '已取消恢复' });
        if (confirmed.save && !await backup.createLocalFile(signal)) return backup.announce({ message: '本机备份未保存，恢复已取消' });
        signal.throwIfAborted();
        await backup.finishRestore(parsed);
    }

    async function restoreRecord(record) {
        await backup.run(async active => {
            backup.announce({ cancellable: true });
            const file = await backup.download(record, active.controller.signal);
            await restoreWithinRun(file, active, record);
        });
    }

    async function restoreLatest() {
        const records = await backup.list();
        if (!records.length) throw new Error('服务器上暂无完整备份');
        return restoreRecord(records[0]);
    }

    async function restoreFile(file) {
        await backup.run(active => restoreWithinRun(file, active));
    }

    function renderState(card) {
        const settings = backup.config();
        const { state } = backup;
        const connected = !!settings.address;
        one(card, '[data-connection]').textContent = connected ? '已配置服务器' : '未配置服务器';
        one(card, '[data-auto]').textContent = settings.auto.enabled ? '自动备份已开启 · 每 ' + settings.auto.hours + ' 小时'
            : '自动备份已关闭';
        const offline = one(card, '[data-offline-status]');
        offline.hidden = !settings.auto.offlineSession;
        offline.textContent = '离线备份已开启 · ' + (state.offlineStatus || '等待首次同步');
        one(card, '[data-last]').textContent = state.latest ? '此设备最近备份 · ' + formatTime(state.latest.savedAt) : '';
        one(card, '[data-message]').textContent = state.message || (state.pending ? '有一份备份等待续传' : '');
        one(card, '[data-transfer]').hidden = !(state.cancellable || state.pending);
        for (const button of card.querySelectorAll('button[data-requires-server]')) {
            button.disabled = !connected || (state.pending && button.dataset.action === 'backup') || state.busy;
        }
        for (const button of card.querySelectorAll('button[data-idle]')) button.disabled = state.busy;
        one(card, '[data-action="unlock"]').hidden = !((settings.auto.enabled || settings.auto.offlineSession) &&
            settings.auto.mode !== 'plain');
        one(card, '[data-action="resume"]').hidden = state.busy || !state.pending;
        one(card, '[data-action="pause"]').hidden = !state.pausable;
        one(card, '[data-action="cancel"]').hidden = state.busy ? !state.cancellable : !state.pending;
        one(card, '[data-action="cancel"]').textContent = state.busy ? '取消操作' : '丢弃待上传备份';
    }

    function mount() {
        const card = document.createElement('details');
        card.className = 'ovo-self-backup';
        card.innerHTML = [
            '<summary class="ovo-backup-heading"><span class="ovo-backup-title">自建服务器备份</span><span data-connection></span>',
            '<svg class="ovo-backup-chevron" viewBox="0 0 24 24" aria-hidden="true"><polyline points="6 9 12 15 18 9" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></summary>',
            '<div class="ovo-backup-content">',
            '<div class="ovo-backup-actions">',
            '<button class="btn btn-neutral" type="button" data-action="configure" data-idle>配置服务器</button>',
            '<button class="btn btn-neutral" type="button" data-action="settings" data-idle>备份设置</button>',
            '<button class="btn btn-neutral" type="button" data-action="status" data-requires-server>检查状态</button>',
            '</div><p class="ovo-backup-detail" data-auto></p><p class="ovo-backup-detail" data-offline-status hidden></p>',
            '<div class="ovo-backup-actions">',
            '<button class="btn btn-primary" type="button" data-action="backup" data-requires-server>立即备份</button>',
            '<button class="btn btn-neutral" type="button" data-action="latest" data-requires-server>恢复最新</button>',
            '<button class="btn btn-neutral" type="button" data-action="history" data-requires-server>备份记录</button>',
            '</div><div class="ovo-backup-actions">',
            '<button class="btn btn-neutral" type="button" data-action="file" data-idle>从文件恢复</button>',
            '<button class="btn btn-neutral" type="button" data-action="unlock" data-idle hidden>解锁自动备份</button>',
            '<input type="file" accept=".ovobak,.ee" data-file hidden></div>',
            '<p class="ovo-backup-detail" data-last></p><p class="ovo-backup-detail" data-message role="status" aria-live="polite"></p>',
            '<div class="ovo-backup-actions" data-transfer hidden>',
            '<button class="btn btn-neutral" type="button" data-action="resume">继续上传</button>',
            '<button class="btn btn-neutral" type="button" data-action="pause">暂停上传</button>',
            '<button class="btn btn-neutral" type="button" data-action="cancel">取消操作</button></div></div>'
        ].join('');
        try {
            card.open = localStorage.getItem(EXPANDED_KEY) === '1';
        } catch {
            // 本地存储不可用时保持默认收起。
        }
        const expansionObserver = new MutationObserver(() => {
            try {
                if (card.open) localStorage.setItem(EXPANDED_KEY, '1');
                else localStorage.removeItem(EXPANDED_KEY);
            } catch {
                // 本地存储不可用时仍可手动展开和收起。
            }
        });
        expansionObserver.observe(card, { attributeFilter: ['open'] });
        const fileInput = one(card, '[data-file]');
        const actions = {
            configure: connectionDialog,
            settings: autoDialog,
            status: statusDialog,
            backup: backupDialog,
            latest: restoreLatest,
            history: historyDialog,
            unlock: unlockDialog,
            file: () => fileInput.click(),
            resume: backup.resume,
            pause: () => backup.abort('pause'),
            cancel: async () => {
                if (backup.state.busy) return backup.abort('discard');
                if (await confirmAction('丢弃待上传备份', '已上传的分片将清理。', '丢弃')) await backup.removeDraft();
            }
        };
        card.addEventListener('click', event => {
            const button = event.target.closest('button[data-action]');
            if (button) Promise.resolve(actions[button.dataset.action]()).catch(showError);
        });
        fileInput.addEventListener('change', () => {
            const file = fileInput.files[0];
            fileInput.value = '';
            if (file) void restoreFile(file).catch(showError);
        });
        currentCard = card;
        renderState(card);
        return card;
    }

    window.addEventListener(backup.STATE_EVENT, () => { if (currentCard?.isConnected) renderState(currentCard); });
    window.OVOSelfBackupUI = { mount, restoreFile };
})();
