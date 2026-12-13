(() => {
    'use strict';
    const V=window.OvoVeo,S=window.OvoVeoService;
    const node=(tag,cls,text)=>{
        const el=document.createElement(tag);
        if(cls)el.className='ovo-veo-'+cls;
        if(text!=null)el.textContent=text;
        return el;
    };
    function button(label,fn,cls='button'){
        const el=node('button',cls,label);
        el.type='button';
        if(cls==='primary'||cls==='button')el.classList.add('btn',cls==='primary'?'btn-primary':'btn-neutral');
        el.addEventListener('click',async e=>{
            if(cls==='clip'&&typeof isInMultiSelectMode!=='undefined'&&isInMultiSelectMode)return;
            e.stopPropagation();
            if(el.dataset.locked)return;
            el.dataset.locked='yes';
            try{await fn(el)}catch(error){
                const output=el.closest('dialog.ovo-veo-dialog')?.querySelector('.ovo-veo-error');
                const reason=V.safe(error,V.profile());
                if(output)output.textContent=reason;else showToast(reason);
            }finally{delete el.dataset.locked}
        });
        return el;
    }
    function note(text){
        const el=node('p','note',text);
        el.classList.add('settings-note');
        return el;
    }
    const stack=[];
    window.addEventListener('popstate',e=>{
        const top=stack.at(-1);
        if(!top||e.state?.ovoVideoSheet===top.id)return;
        e.stopImmediatePropagation();
        if(top.dialog.open&&(top.restorePlayer()||window.closeCenteredSelectInDialog?.(top.dialog))){
            history.pushState({...history.state,ovoVideoSheet:top.id},'');
            return;
        }
        top.back=true;
        if(top.dialog.open)top.dialog.close();else top.finish();
    },true);
    function sheet(title,trigger=document.activeElement){
        const dialog=node('dialog','dialog'),header=node('header','head'),body=node('div','body'),foot=node('footer','foot');
        dialog.classList.add('settings-dialog');
        const frame=node('div');
        frame.className='settings-dialog-frame';
        header.classList.add('settings-dialog-header');
        body.classList.add('settings-dialog-body');
        foot.classList.add('settings-dialog-footer');
        const close=button('',()=>dialog.close(),'x');
        close.setAttribute('aria-label','关闭');
        const error=node('div','error');
        error.setAttribute('role','alert');
        const heading=node('h2',null,title);
        heading.tabIndex=-1;
        heading.autofocus=true;
        header.append(heading,close);
        dialog.setAttribute('aria-label',title);
        frame.append(header,body,error,foot);
        dialog.append(frame);
        document.body.append(dialog);
        let resolve;
        const done=new Promise(r=>resolve=r);
        const item={dialog,id:V.uid(),restorePlayer(){
            const full=dialog.querySelector('.ovo-veo-expanded .ovo-veo-icon[aria-label="退出全屏"]');
            if(!full)return false;
            full.click();full.focus({preventScroll:true});
            return true;
        },finish(){
            if(stack.at(-1)!==item)return;
            stack.pop();dialog.remove();
            if(trigger?.isConnected)trigger.focus({preventScroll:true});
            resolve(dialog.returnValue);
        }};
        stack.push(item);
        dialog.showModal();
        try{history.pushState({...history.state,ovoVideoSheet:item.id},'');}catch{item.back=true;}
        dialog.addEventListener('close',()=>{
            if(!item.back&&history.state?.ovoVideoSheet===item.id)history.back();
            else item.finish();
        },{once:true});
        dialog.addEventListener('cancel',e=>{e.preventDefault();if(!item.restorePlayer())dialog.close()});
        dialog.addEventListener('keydown',e=>{
            if(e.key!=='Escape'||document.fullscreenElement)return;
            e.preventDefault();e.stopPropagation();
            if(!item.restorePlayer())dialog.close();
        });
        dialog.addEventListener('click',e=>{
            e.stopPropagation();
            if(e.target!==dialog)return;
            const rect=dialog.getBoundingClientRect();
            if(e.clientX<rect.left||e.clientX>rect.right||e.clientY<rect.top||e.clientY>rect.bottom)dialog.close();
        });
        return {dialog,body,foot,done,error,cancel(){
            close.hidden=true;
            foot.append(button('取消',()=>dialog.close()));
        },submit(label,fn){
            foot.append(button(label,async()=>{
                error.textContent='';
                if(await fn()!==false&&dialog.open)dialog.close('ok');
            },'primary'));
        }};
    }
    V.explain=text=>{
        const s=sheet('暂时无法生成');
        s.body.append(note(text));s.submit('知道了',()=>true);
    };
    V.confirm=async(title,text,accept)=>{
        const s=sheet(title);
        s.body.append(note(text));
        s.cancel();
        s.submit(accept,()=>true);
        return await s.done==='ok';
    };
    function group(parent,label){
        const area=node('details','more');
        area.append(node('summary',null,label));parent.append(area);
        return area;
    }
    function options(el,values,current){
        el.replaceChildren();
        for(const val of values)el.add(Array.isArray(val)?new Option(val[1],val[0]):new Option(val,val));
        el.value=current;
        if(el.selectedIndex<0)el.selectedIndex=0;
    }
    function field(parent,label,kind,value,values){
        const input=node(kind==='select'||kind==='textarea'?kind:'input');
        input.setAttribute('aria-label',label);
        if(kind==='file'){
            input.type='file';
            input.hidden=true;
            const pick=button(label,()=>{input.value='';input.click()});
            parent.append(input,pick);
            return input;
        }
        const row=node('label','row');
        row.dataset.kind=kind;
        row.classList.add(kind==='checkbox'?'settings-switch-row':'settings-field');
        if(kind==='select')options(input,values,value);
        else if(kind==='textarea'){input.rows=3;input.value=value||''}
        else {
            input.type=kind;
            if(kind==='checkbox')input.checked=!!value;
            else input.value=value??'';
            if(kind==='password')input.autocomplete='new-password';
        }
        const caption=node('span','label',label);
        if(kind==='checkbox'){
            const toggle=node('span'),track=node('span');
            toggle.className='kkt-switch';track.className='kkt-slider';
            input.setAttribute('role','switch');
            toggle.append(input,track);
            row.append(caption,toggle);
        }else{
            if(kind==='number')input.inputMode='numeric';
            row.append(caption,input);
        }
        parent.append(row);
        return input;
    }
    const key=()=>document.getElementById('veo-role');
    const current=()=>db.characters.find(c=>c.id===currentChatId);
    function route(p){try{return S.route(p)}catch{return {}}}
    const entries={positive:'视频提示词',negative:'不希望出现的内容',rule:'什么时候发送',guide:'提示词写法'};
    function prompts(area,p,draft){
        const form={};
        for(const [k,label] of Object.entries(entries))form[k]=field(area,label,'textarea',p[k]??V.defaults[k]);
        const fill=value=>{for(const k of Object.keys(entries))form[k].value=typeof value[k]==='string'?value[k].slice(0,5000):V.defaults[k]};
        const read=()=>Object.fromEntries(Object.entries(form).map(([k,f])=>[k,f.value.trim()]));
        const presets=draft.presets??=[];
        const name=field(area,'预设名字','text','');
        const select=field(area,'选择预设','select','',[]);
        const list=()=>options(select,[['','未选择'],...presets.map((item,i)=>[String(i),item.name])],'');
        list();
        select.onchange=()=>{
            const item=presets[select.value];
            if(item){fill(item);name.value=item.name}
        };
        const tools=node('div','tools');
        area.append(tools);
        tools.append(button('保存为预设',()=>{
            if(!name.value.trim())throw Error('先给预设起个名字');
            const item={name:name.value.trim(),...read()};
            const i=presets.findIndex(val=>val.name===item.name);
            if(i>=0)presets[i]=item;else presets.push(item);
            list();select.value=String(i>=0?i:presets.length-1);
        }),button('恢复默认',()=>fill(V.defaults)),button('导出提示词',()=>{
            const file=new Blob([JSON.stringify({name:name.value.trim(),...read()},null,2)],{type:'application/json'});
            const link=document.createElement('a');
            link.href=URL.createObjectURL(file);link.download='veo-prompts.json';
            area.append(link);link.click();link.remove();
            setTimeout(()=>URL.revokeObjectURL(link.href),60000);
        }));
        const file=field(tools,'导入提示词','file');
        file.accept='.json';
        file.onchange=async()=>{
            try{
                if(!file.files[0]||file.files[0].size>65536)throw Error();
                const data=JSON.parse(await file.files[0].text());
                if(!Object.keys(entries).some(k=>typeof data?.[k]==='string'))throw Error();
                fill(data);name.value=String(data.name||'').slice(0,60);
            }catch{area.closest('dialog').querySelector('.ovo-veo-error').textContent='请选择导出的提示词文件'}
        };
        return read;
    }
    // Keep the test only for the lifetime of this settings window. Closing the
    // child lets the same test be reopened without paying for a second job.
    function testPanel(parent,read){
        const entry=button('测试生成视频',open);
        entry.classList.add('ovo-veo-test-entry');
        const example='一只橘猫趴在窗台上，慢慢睁开眼睛，抬头看向镜头。窗帘随风轻轻摆动。';
        let prompt=example,photos=[],mode='image',attempt=null,preview=null,refresh=null;
        let photoTarget='';
        let busy=false,status='',failure='',preparing=false;
        function update(){
            entry.textContent=busy?'查看测试进度':preview?'查看测试视频':attempt?.id?'继续查询测试':'测试生成视频';
            refresh?.();
        }
        function describeError(error,p){
            const message=V.safe(error,p);
            return message==='Failed to fetch'?'连接失败，请检查网络、接口地址和服务商是否允许网页直接访问。':message;
        }
        async function run(){
            const task=attempt;
            const active=()=>parent.dialog.open&&task===attempt;
            busy=true;failure='';status=task.id?'正在查询…':'正在提交…';
            preview=null;update();
            try{
                const blob=await S.testVideo(task,active,text=>{status=text;update()});
                if(!active())return;
                const info=await V.inspect(blob);
                if(!active())return;
                preview={blob,seconds:info.seconds,mute:task.job.mute};
                status='生成完成';attempt=null;
            }catch(error){
                if(!active())return;
                failure=describeError(error,task.config);
                status=task.id?'查询中断':'生成失败';
                if(!task.id)attempt=null;
            }finally{
                busy=false;
                if(parent.dialog.open)update();
            }
        }
        function open(){
            const p=read();
            let caps;
            try{caps=S.validate(p)}
            catch(error){
                if(!attempt&&!preview){
                    parent.error.textContent=describeError(error,p);
                    return;
                }
            }
            parent.error.textContent='';
            // A new destination must never inherit photos chosen for the previous one.
            if(photoTarget!==caps?.start){
                photos=[];mode='image';photoTarget=caps?.start;
            }
            const s=sheet('测试生成视频',entry);
            s.dialog.classList.add('ovo-veo-test');
            const state=node('div','test-status');
            state.setAttribute('role','status');
            const result=node('div','test-result');
            const problem=node('div','test-error');
            const reason=note('');
            const copy=button('复制报错',async el=>{
                try{await navigator.clipboard.writeText(reason.textContent);el.textContent='已复制'}
                catch{
                    const range=document.createRange();
                    range.selectNodeContents(reason);
                    const selection=window.getSelection();
                    selection.removeAllRanges();selection.addRange(range);
                    el.textContent='请长按复制';
                }
            });
            const forget=button('停止查询',async()=>{
                if(!attempt?.id||busy)return;
                if(!await V.confirm('停止查询','停止后无法在这里找回这次结果，服务商仍可能生成并计费。','停止查询'))return;
                attempt=null;failure='';status='';update();
                input.focus();
            });
            const recovery=node('div','bar');
            recovery.append(copy,forget);
            problem.append(reason,recovery);
            const form=node('div','config');
            s.body.append(state,problem,result,form);
            const model=note('');
            form.append(model);
            const input=field(form,'测试提示词','textarea',prompt);
            input.oninput=()=>{prompt=input.value};
            const canUpload=!!caps?.frames,canLock=canUpload&&caps.refs;
            const media=node('div','test-media'),thumbs=node('div','bar'),actions=node('div','bar');
            media.hidden=!canUpload;
            form.append(media);
            const use=field(media,'图片用途','select',mode,[['image','让图片动起来'],['ref','锁定人物长相']]);
            media.append(thumbs,actions);
            const file=field(actions,'添加参考图','file');
            file.accept='image/png,image/jpeg,image/webp';
            const pick=actions.querySelector('button');
            const remove=button('移除图片',()=>{photos=[];s.error.textContent='';drawPhotos()});
            actions.append(remove);
            const tip=note('');
            media.append(tip);
            const images=()=>canUpload?photos.slice(0,canLock&&mode==='ref'?3:1):[];
            function drawPhotos(){
                const list=images();
                const lock=canLock&&mode==='ref';
                use.parentNode.hidden=!canLock;
                file.multiple=lock;
                pick.textContent=list.length?'更换参考图':'添加参考图';
                remove.hidden=thumbs.hidden=!list.length;
                thumbs.replaceChildren();
                for(const image of list){
                    const img=node('img','ref');
                    img.src=image.dataUrl;img.alt='测试参考图';
                    thumbs.append(img);
                }
                tip.textContent=lock?'锁脸可选同一人的 1 至 3 张照片，时长 8 秒。':
                    list.length?'第一张图片用作视频开头。':'不选图片时，按文字生成。';
                const summary=[p.ratio==='9:16'?'竖屏 9∶16':'横屏 16∶9'];
                if(caps?.audio)summary.push((lock&&list.length?8:p.seconds)+' 秒',p.quality,p.audio?'有声':'静音');
                model.textContent=p.model+(caps?.audio||p.model.length>22?'\n':' · ')+summary.join(' · ');
            }
            use.onchange=()=>{mode=use.value;drawPhotos()};
            file.onchange=async()=>{
                const files=Array.from(file.files);
                if(!files.length)return;
                preparing=true;s.error.textContent='';render();
                try{
                    if(files.length>(file.multiple?3:1))throw Error('请按当前模式允许的数量选择图片');
                    const prepared=await Promise.all(files.map(f=>OvoFaceLock.resolveReference({referenceImage:f})));
                    if(s.dialog.open)photos=prepared;
                }catch(error){s.error.textContent=describeError(error,p)}
                finally{preparing=false;if(s.dialog.open){drawPhotos();render()}}
            };
            drawPhotos();
            const notice=note('');
            s.body.append(notice);
            const back=button('返回设置',()=>s.dialog.close());
            const start=button('开始生成',async()=>{
                if(busy||preparing)return;
                s.error.textContent='';
                if(attempt?.id){await run();return}
                if(!caps){s.error.textContent='请返回设置，补全接口地址、密钥和模型。';return}
                if(!prompt.trim()){s.error.textContent='请填写测试提示词';input.focus();return}
                const refs=images(),kind=refs.length?(canLock?mode:'image'):'text';
                const charge=['将向 '+new URL(p.url).host+' 提交一次视频生成请求，可能扣费。',
                    refs.length?'同时发送 '+refs.length+' 张测试图片。':'',
                    refs.length&&caps.upload?'图片会用本配置的密钥上传到 kieai.redpandaai.co。':'',
                    '测试结果不会发到聊天里。'].filter(Boolean).join('\n');
                if(!await V.confirm('确认测试生成',charge,'确认生成')||!s.dialog.open)return;
                const text=[prompt.trim(),p.positive,kind==='ref'?'Keep the person identical to the reference photos.':'',
                    !caps.audio&&p.negative?'Avoid: '+p.negative:''].filter(Boolean).join('\n');
                attempt={config:p,images:refs,job:{prompt:text,negative:p.negative,mode:kind,ratio:p.ratio,
                    seconds:kind==='ref'?8:p.seconds,mute:!p.audio}};
                await run();
            },'primary');
            s.foot.append(back,start);
            let current=null;
            function dispose(){
                if(!current)return;
                current.video.pause();current.video.removeAttribute('src');
                URL.revokeObjectURL(current.url);current=null;result.replaceChildren();
            }
            function render(){
                if(!s.dialog.open)return;
                state.hidden=!status;state.textContent=status;
                state.classList.toggle('pending',busy);
                problem.hidden=!failure;
                forget.hidden=!attempt?.id;
                if(reason.textContent!==failure){reason.textContent=failure;copy.textContent='复制报错'}
                form.hidden=busy||!!attempt?.id;
                start.disabled=busy||preparing;
                pick.disabled=remove.disabled=use.disabled=preparing;
                start.textContent=busy?'生成中…':attempt?.id?'继续查询':preview?'重新生成':failure?'重试':'开始生成';
                notice.textContent=busy?'返回设置后可再点进来查看进度。关闭设置会停止查询，服务商仍可能计费。':
                    attempt?.id?'继续查询只会查看原任务，不会重新提交。':preview?'请在关闭设置前保存视频。':
                    '使用当前设置，可能收费，不发到聊天。';
                if(!preview)dispose();
                result.hidden=!preview;
                if(preview&&!current){
                    const video=node('video','video'),url=URL.createObjectURL(preview.blob);
                    current={video,url};video.playsInline=true;video.muted=preview.mute;video.src=url;
                    const save=node('a','button','保存视频');
                    save.classList.add('btn','btn-neutral');save.href=url;
                    save.download='Veo-test-'+Date.now()+(preview.blob.type==='video/webm'?'.webm':'.mp4');
                    result.append(playerControls(video,preview),save);
                }
                if(busy||preview||failure)s.body.scrollTop=0;
            }
            refresh=render;render();
            s.dialog.addEventListener('close',()=>{refresh=null;dispose()},{once:true});
        }
        return entry;
    }
    function preferences(trigger){
        const s=sheet('Veo 视频生成',trigger);
        s.cancel();
        const draft=structuredClone(V.settings());
        const profiles=draft.profiles??=[];
        const choose=field(s.body,'当前配置','select','',[]);
        const target=node('div','config');
        const blank=()=>({id:V.uid(),name:'新配置',ratio:'9:16',seconds:8,quality:'720p',audio:true});
        const bar=node('div','bar');
        s.body.append(bar,target);
        let read;
        const test=testPanel(s,()=>read());
        function load(p){
            s.error.textContent='';
            target.replaceChildren();
            options(choose,[...profiles.map(it=>[it.id,it.name]),...(!profiles.includes(p)?[[p.id,p.name]]:[])],p.id);
            choose.parentNode.hidden=!profiles.length;
            bar.hidden=!profiles.length;
            const url=field(target,'接口地址','url',p.url);
            url.placeholder='https://…';
            const secret=field(target,'密钥','password',p.key);
            secret.placeholder='填写视频服务密钥';
            const model=node('input');
            model.type='text';model.value=p.model||'';
            model.setAttribute('aria-label','模型');
            model.placeholder='填写或拉取模型';
            const modelField=node('div','row');
            modelField.classList.add('settings-field');
            const modelLabel=node('label','label','模型');
            model.id='ovo-veo-model-'+V.uid();
            modelLabel.htmlFor=model.id;
            target.append(modelField);
            const modelRow=node('div','model');
            modelField.append(modelLabel,modelRow);
            const hint=note('');
            const models=node('select');
            models.setAttribute('aria-label','可选模型');
            models.id=model.id+'-list';
            models.hidden=true;
            modelRow.append(model,models);
            models.onchange=()=>{
                if(!models.value){
                    models.hidden=true;model.hidden=false;modelLabel.htmlFor=model.id;
                    model.focus();model.select();
                    return;
                }
                model.value=models.value;update();
            };
            const loadModels=button('拉取模型',async btn=>{
                const config=read();
                btn.disabled=true;s.error.textContent='';
                try{
                    const list=await S.models(config);
                    if(config.url!==url.value.trim())return;
                    if(!list.length)throw Error('没有找到模型，可手动填写。');
                    options(models,[...list,['','手动填写模型名']],config.model||list[0]);
                    model.hidden=true;models.hidden=false;
                    modelLabel.htmlFor=models.id;
                    models.onchange();
                    hint.textContent=['kie','cloud'].includes(route(config).kind)?'显示内置模型，未验证账户。':'已获取模型列表。';
                }catch(e){s.error.textContent=V.safe(e,config)}
                finally{btn.disabled=false}
            });
            loadModels.classList.add('api-fetch-btn','btn-small');
            modelRow.append(loadModels);
            target.append(hint);
            const ratio=field(target,'画面比例','select',p.ratio,[['9:16','竖屏 9∶16'],['16:9','横屏 16∶9']]);
            const duration=field(target,'视频时长','select',p.seconds,[[4,'4 秒'],[6,'6 秒'],[8,'8 秒']]);
            const quality=field(target,'清晰度','select',p.quality,['720p','1080p']);
            const audio=field(target,'生成声音','checkbox',p.audio!==false);
            const name=field(target,'配置名称','text',p.name==='新配置'?'':p.name);
            name.parentNode.hidden=!profiles.length;
            name.placeholder='默认用模型名';
            if(profiles.length)target.insertBefore(name.parentNode,url.parentNode);
            target.append(test);
            const getPrompts=prompts(group(target,'提示词与预设'),p,draft);
            const update=()=>{
                const caps=route({url:url.value.trim(),model:model.value.trim()});
                duration.parentNode.hidden=!caps.durations?.length;
                quality.parentNode.hidden=!caps.quality?.length;
                audio.closest('.ovo-veo-row').hidden=!caps.audio;
                hint.textContent=caps.kind==='cloud'?'谷歌云需含项目和地区的完整地址。密钥栏填临时访问令牌，不能填服务账号文件。':
                    caps.kind==='google'?'使用谷歌兼容地址，原版预览服务已下线。':
                    url.value.trim()?'时长、画质和原声由模型决定。':'';
            };
            url.oninput=()=>{models.hidden=true;model.hidden=false;modelLabel.htmlFor=model.id;update()};model.oninput=update;update();
            read=()=>({id:p.id,name:name.value.trim()||model.value.trim(),url:url.value.trim(),key:secret.value.trim(),model:model.value.trim(),
                ratio:ratio.value,seconds:Number(duration.value),quality:quality.value,audio:audio.closest('.ovo-veo-row').hidden||audio.checked,...getPrompts()});
        }
        choose.onchange=()=>load(profiles.find(it=>it.id===choose.value)||blank());
        bar.append(button('新增配置',()=>load(blank())),button('删除配置',async()=>{
            const index=profiles.findIndex(it=>it.id===choose.value);
            if(index<0)return;
            if(!await V.confirm('删除配置','删除后，关联任务可能无法继续查询。保存设置后生效。','删除'))return;
            profiles.splice(index,1);load(profiles[0]||blank());
        }));
        load(profiles.find(p=>p.id===draft.active)||profiles[0]||blank());
        s.body.append(note('配置和密钥仅保存在当前浏览器，不随聊天备份。'));
        s.submit('保存',async()=>{
            const p=read();
            if(!p.key&&!p.url&&!p.model&&!profiles.length)draft.active='';
            else{
                S.validate(p);draft.active=p.id;
                const i=profiles.findIndex(it=>it.id===p.id);
                if(i<0)profiles.push(p);else profiles[i]=p;
            }
            await V.configure(draft);
        });
    }
    function roleSettings(chat,trigger){
        if(!chat)return;
        const s=sheet('视频消息',trigger),r=structuredClone(V.role(chat)),p=V.profile(),caps=route(p);
        s.cancel();
        const enable=field(s.body,'允许角色发送视频','checkbox',r.enabled);
        if(!p)s.body.append(note('先到「接口设置 → 生图服务」配置 Veo。'));
        const controls=node('div','config');s.body.append(controls);
        const proactive=field(controls,'允许主动发送','checkbox',r.proactive);
        const freq=field(controls,'主动发送频率','select',r.frequency,['很少','自然','经常']);
        const auto=field(controls,'生成方式','select',r.auto?'auto':'manual',[['manual','点击生成'],['auto','自动生成']]);
        const notice=note('自动生成可能扣费。上传图片、续拍和额外生图仍需确认。');
        controls.append(notice);
        const mode=field(controls,'生成模式','select',r.mode,[['auto','智能判断'],['text','只用文字'],
            ...(caps.refs&&caps.frames?[['ref','直接参考人物']]:[]),...(caps.frames?[['frame','先生成图片']]:[])]);
        const locks=node('div','config');
        controls.append(locks);
        const toggles={};
        for(const [who,title] of [['self','角色'],['user','我的']]){
            const toggle=toggles[who]=field(locks,title+'视频锁脸','checkbox',r[who]);
            const area=group(locks,title+'参考图');
            const list=node('div','bar');
            const tools=node('div','bar');
            area.append(note('默认沿用生图参考图。另选的照片仅用于视频，先生成图片时只取第一张。'),list,tools);
            const input=field(tools,'选取照片','file');
            input.accept='image/png,image/jpeg,image/webp';input.multiple=!!caps.refs;
            function draw(){
                list.replaceChildren();
                const photos=r[who+'Refs']?.length?r[who+'Refs']:[chat[who==='self'?'imageFaceLock':'userImageFaceLock']?.referenceImage];
                for(const src of photos){
                    if(!src)continue;
                    const img=node('img','ref');img.src=src;img.alt=title+'参考图';list.append(img);
                }
                if(!list.children.length)list.append(note('尚未选择'));
            }
            tools.append(button('恢复跟随生图',()=>{delete r[who+'Refs'];draw()}));
            draw();
            input.onchange=async()=>{
                try{
                    const items=Array.from(input.files);
                    if(!items.length)return;
                    if(items.length>(caps.refs?3:1))throw Error('当前最多选择 '+(caps.refs?3:1)+' 张同一人物的照片');
                    r[who+'Refs']=await Promise.all(items.map(f=>compressImage(f,{maxWidth:1024,maxHeight:1024,quality:.9})));
                    draw();
                }catch(error){s.error.textContent=error.message}
            };
            toggle.onchange=()=>{area.hidden=!toggle.checked};toggle.onchange();
        }
        const extra=group(controls,'拍摄、声音与提示词');
        const style=field(extra,'拍摄风格','select',r.style,['自动','手机随手拍','前置自拍','第一人称','日常记录','电影感','写实','动漫','自定义']);
        const sound=field(extra,'声音','select',r.sound,['自动判断','角色说话','仅环境音','静音']);
        if(!caps.audio)extra.append(note('声音由提示词引导，静音会默认关闭本机播放声音，下载的原片可能有声。'));
        const voice=field(extra,'音色和语气','text',r.voice);
        const language=field(extra,'台词语言','text',r.language);language.placeholder='跟随角色';
        const prompt=field(extra,'角色专属提示词','textarea',r.prompt);
        const continuity=field(extra,'延续最近的画面','checkbox',r.continuity);
        const limit=field(extra,'每日提交上限','number',r.limit??3);limit.min='0';limit.max='999';
        extra.append(note('0 表示不限次数。今天已提交 '+V.countToday(chat).length+' 次。主动频率由聊天模型按提示判断。'));
        const refresh=()=>{
            controls.hidden=!enable.checked;freq.parentNode.hidden=!proactive.checked;
            notice.hidden=auto.value!=='auto';locks.hidden=mode.value==='text'||!caps.frames;
            if(p&&!caps.frames){mode.value='text';mode.parentNode.hidden=true}
            sound.parentNode.hidden=p?.audio===false;
            voice.parentNode.hidden=language.parentNode.hidden=sound.parentNode.hidden||['静音','仅环境音'].includes(sound.value);
        };
        for(const el of [enable,proactive,auto,mode,sound])el.onchange=refresh;
        refresh();
        s.submit('保存',async()=>{
            if(!limit.checkValidity())throw Error('每日上限请填 0 到 999 的整数');
            const old=chat.veo;
            chat.veo={...r,enabled:enable.checked,proactive:proactive.checked,frequency:freq.value,auto:auto.value==='auto',
                mode:mode.value,self:toggles.self.checked,user:toggles.user.checked,style:style.value,sound:sound.value,voice:voice.value,
                language:language.value,prompt:prompt.value,continuity:continuity.checked,limit:Number(limit.value)};
            if(!await saveCharacter(chat.id)){chat.veo=old;throw Error('未能保存视频设置')}
        });
    }

    // Keep playback controls in the same dialog, including when the video is enlarged.
    function playerControls(video,version){
        const stage=node('div','stage'),tools=node('div','transport');
        const icons={
            播放:'M6 4l13 8-13 8Z',暂停:'M8 5v14M16 5v14',
            静音:'M3 9h4l5-4v14l-5-4H3ZM16 9q3 3 0 6M19 6q6 6 0 12',
            打开声音:'M3 9h4l5-4v14l-5-4H3ZM16 9l6 6m0-6-6 6',
            全屏:'M3 9V4h5M16 4h5v5M21 15v5h-5M8 20H3v-5',
            退出全屏:'M8 4v5H3M21 9h-5V4M16 20v-5h5M3 15h5v5'
        };
        function icon(el,name){
            if(el.getAttribute('aria-label')===name)return;
            const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
            svg.setAttribute('viewBox','0 0 24 24');
            svg.setAttribute('aria-hidden','true');
            const path=document.createElementNS(svg.namespaceURI,'path');
            path.setAttribute('d',icons[name]);svg.append(path);
            el.setAttribute('aria-label',name);el.replaceChildren(svg);
        }
        const toggle=()=>video.paused?video.play():video.pause();
        const playButton=button('',toggle,'icon');
        video.addEventListener('click',()=>playButton.click());
        const mute=button('',()=>{video.muted=!video.muted},'icon');
        const full=button('',async()=>{
            if(document.fullscreenElement===stage)return document.exitFullscreen();
            if(document.fullscreenEnabled&&stage.requestFullscreen){
                try{await stage.requestFullscreen();return}catch{/* Mobile browser without element fullscreen. */}
            }
            stage.classList.toggle('ovo-veo-expanded');
            update();
        },'icon');
        const seek=node('input','seek'),time=node('span','time');
        seek.type='range';seek.min='0';seek.step='0.01';seek.value='0';
        seek.setAttribute('aria-label','视频进度');
        const format=n=>Math.floor(n/60)+':'+String(Math.floor(n%60)).padStart(2,'0');
        function update(){
            const total=Number.isFinite(video.duration)&&video.duration>0?video.duration:version.seconds||8;
            const pos=Math.min(total,video.currentTime||0);
            seek.max=String(total);seek.value=String(pos);
            seek.style.setProperty('--played',100*pos/total+'%');
            time.textContent=format(pos)+' / '+format(total);
            seek.setAttribute('aria-valuetext',time.textContent);
            icon(playButton,video.paused?'播放':'暂停');
            icon(mute,video.muted?'打开声音':'静音');
            icon(full,document.fullscreenElement===stage||stage.classList.contains('ovo-veo-expanded')?'退出全屏':'全屏');
        }
        for(const event of ['durationchange','timeupdate','play','pause','volumechange','ended'])video.addEventListener(event,update);
        seek.oninput=()=>{video.currentTime=Number(seek.value);update()};
        stage.addEventListener('fullscreenchange',update);
        tools.append(playButton,time,seek,mute,full);
        stage.append(video,tools);update();
        return stage;
    }
    async function play(msg,trigger,version=V.selected(msg)){
        if(!version)return;
        const s=sheet('视频',trigger);
        s.dialog.classList.add('ovo-veo-player');
        try{
            const file=await V.media('get',version.id);
            if(!s.dialog.open)return;
            if(!file?.blob)throw Error('本机没有这段视频，可能已经清理。');
            const video=node('video','video');
            const url=URL.createObjectURL(file.blob);
            video.playsInline=true;video.muted=!!version.mute;video.src=url;
            s.dialog.addEventListener('close',()=>{video.pause();video.removeAttribute('src');URL.revokeObjectURL(url)},{once:true});
            s.body.append(playerControls(video,version));
            if(msg.veo.description)s.body.append(note(msg.veo.description));
            const save=node('a','button','保存视频');
            save.classList.add('btn','btn-primary');
            save.href=url;save.download='Veo-'+(version.time||Date.now())+(file.blob.type==='video/webm'?'.webm':'.mp4');
            s.foot.append(save);
            video.play().catch(()=>{});
        }catch(e){s.error.textContent=e.message}
    }
    function paint(tile,chat,msg){
        const v=msg.veo,version=V.selected(msg),state=v.state;
        tile.replaceChildren();
        tile.dataset.state=state;
        tile.setAttribute('aria-busy',String(state==='busy'));
        const landscape=(version?.ratio||v.job?.ratio||V.profile()?.ratio)==='16:9';
        tile.classList.toggle('wide',landscape);
        if(state==='ready'&&version){
            const cover=node('img','poster');
            cover.alt='';
            const duration=Math.floor(version.seconds/60).toString().padStart(2,'0')+':'+String(version.seconds%60).padStart(2,'0');
            tile.setAttribute('aria-label','播放视频 '+duration+' '+v.description);
            tile.append(cover,node('span','play'),node('span','duration',duration));
            V.media('get',version.id).then(file=>{
                if(!cover.parentNode)return;
                if(file?.cover)cover.src=file.cover;
                else tile.replaceChildren(node('span',null,'本机没有视频文件'));
            }).catch(()=>tile.replaceChildren(node('span',null,'读取失败')));
        }else{
            const text={busy:'视频生成中…',pending:'点击生成视频',failed:'视频生成失败',paused:'查询中断'}[state]||'视频未生成';
            const mark=node('span',state==='busy'?'spinner':state==='pending'?'camera':'alert',state==='failed'||state==='paused'?'!':'');
            tile.append(mark,node('span',null,text));
            if(state==='failed'||state==='paused')tile.append(node('span','retry',state==='paused'?'继续查询':'重新生成'));
            tile.setAttribute('aria-label',tile.textContent);
        }
    }
    function bubble(chat,msg){
        const tile=button('',el=>{
            if(typeof isInMultiSelectMode!=='undefined'&&isInMultiSelectMode)return;
            if(msg.veo.state==='ready')return play(msg,el);
            if(!chat||msg.veo.shared||msg.veo.state==='busy')return;
            return V.start(chat,msg);
        },'clip');
        const holder=node('div','holder');
        holder.append(tile);paint(tile,chat,msg);
        return holder;
    }
    async function details(chat,msg,trigger){
        const s=sheet('视频详情',trigger),v=msg.veo;
        s.body.append(note(v.description));
        if(v.error)s.body.append(note(v.error));
        if(v.shared)return;
        const prompt=field(s.body,'视频提示词','textarea',v.prompt);
        prompt.rows=5;
        prompt.disabled=!!v.job;
        if(!v.job){
            s.submit('保存提示词',async()=>{
                if(!prompt.value.trim())throw Error('请填写视频提示词');
                v.prompt=prompt.value.trim();await V.persist(chat,msg);
            });
        }
        if(v.versions.length){
            const box=group(s.body,'历史版本和实际提示词（'+v.versions.length+'）');
            v.versions.forEach((version,i)=>{
                const row=node('div','bar');
                row.append(button('播放版本 '+(i+1),el=>play(msg,el,version)));
                if(!v.job)row.append(button(i===v.index?'当前版本':'使用这版',async()=>{
                    v.index=i;v.state='ready';delete v.error;
                    await V.persist(chat,msg);s.dialog.close();
                }));
                box.append(row,note([version.prompt,version.negative?'避免出现 '+version.negative:''].filter(Boolean).join('\n')));
            });
        }
        if(!v.job)s.foot.prepend(button(v.versions.length?'重新生成':'生成视频',async()=>{
            if(!prompt.value.trim())throw Error('请填写视频提示词');
            v.prompt=prompt.value.trim();
            await V.persist(chat,msg);
            s.dialog.close();await s.done;
            await V.start(chat,msg);
        }));
        if(v.state==='paused'){
            s.foot.append(button('继续查询',async()=>{s.dialog.close();await s.done;await V.start(chat,msg)}),
                button('停止查询',async()=>{
                    if(!await V.confirm('停止查询','只能停止本机查询，服务商可能仍在生成和计费。','停止查询'))return;
                    delete v.job;v.state=v.versions.length?'ready':'pending';delete v.error;
                    await V.persist(chat,msg);s.dialog.close();
                }));
        }
    }
    async function animate(chat,source,trigger,extension){
        const s=sheet(extension?'续拍视频':'让图片动起来',trigger);
        s.cancel();
        const input=field(s.body,'动作和镜头','textarea','');
        input.placeholder='留空时按原画面自然延续';
        const line=field(s.body,'台词（可不填）','text','');
        const presets=V.settings().presets||[];
        const select=presets.length?field(s.body,'提示词预设','select','',[['','跟随当前配置'],...presets.map((p,i)=>[String(i),p.name])]):null;
        s.body.append(note('先在聊天里添加待生成的视频，点气泡确认后才会发送给视频服务。'));
        s.submit('添加到聊天',async()=>{
            if(!V.role(chat).enabled)throw Error('请先在这个角色的设置中开启视频消息');
            if(!db.characters.includes(chat)||currentChatId!==chat.id)throw Error('请回到原会话再操作');
            const extra={};
            if(extension)extra.extend={id:extension.id,ratio:extension.ratio};
            else{
                const image=await OvoFaceLock.resolveReference({referenceImage:source});
                const blob=await (await fetch(image.dataUrl)).blob();
                extra.source=V.uid();
                await V.media('put',extra.source,{blob});
            }
            if(!s.dialog.open)return;
            const preset=presets[select?.value];
            if(preset)extra.preset={positive:preset.positive,negative:preset.negative};
            const prompt=[input.value.trim()||'Continue the scene with natural motion. Keep the subjects and lighting consistent.',
                line.value.trim()?'Dialogue: '+line.value.trim():''].filter(Boolean).join('\n');
            const msg=V.make(chat,[extension?'续拍':'照片转视频',input.value.trim(),line.value.trim()].filter(Boolean).join(' · '),prompt,'other',extra);
            const views=window.OvoChatViews;
            if(views)views.tag(msg,views.scope(chat,views.view(chat)));
            chat.history.push(msg);
            if(!await saveCharacter(chat.id)){
                chat.history=chat.history.filter(m=>m!==msg);
                throw Error('未能保存视频消息');
            }
            if(currentChatId===chat.id)renderMessages(false,true);
        });
    }
    function actions(chat,msg,wrapper,type){
        const trigger=wrapper.querySelector('.ovo-veo-clip,.image-bubble');
        const version=V.selected(msg),caps=route(V.profile());
        const list=[];
        if(msg.veo){
            if(version)list.push({label:'播放与保存',action:()=>play(msg,trigger)});
            if(type==='private'&&!msg.veo.shared){
                list.push({label:'视频详情',action:()=>details(chat,msg,trigger)});
                if(version&&!msg.veo.job){
                    list.push({label:'重新生成视频',action:()=>V.start(chat,msg)});
                    if(caps.extend&&version.endpoint===caps.start&&version.seconds<=30&&version.quality!=='1080p')
                        list.push({label:'继续拍摄',action:()=>animate(chat,null,trigger,version)});
                }
            }
        }else if(type==='private'&&caps.frames&&V.role(chat).enabled&&!msg.stickerData){
            const src=wrapper.querySelector('.image-bubble:not(.sticker-bubble) img')?.src;
            if(src)list.push({label:'让图片动起来',action:()=>animate(chat,src,trigger)});
        }
        return list;
    }
    function album(chat,trigger){
        if(!chat)return;
        const s=sheet('视频相册',trigger);
        const grid=node('div','grid');
        function render(){
            const all=chat.history.filter(m=>m.veo&&!m.isWithdrawn).reverse();
            grid.replaceChildren();
            if(!all.length)grid.append(note('还没有视频消息'));
            for(const msg of all){
                const item=node('div','item');
                item.append(bubble(chat,msg),button(msg.veo.description||'视频详情',el=>details(chat,msg,el),'caption'));
                grid.append(item);
            }
        }
        const listener=e=>{if(e.detail===chat.id)render()};
        document.addEventListener('ovo-veo-change',listener);
        s.dialog.addEventListener('close',()=>document.removeEventListener('ovo-veo-change',listener),{once:true});
        s.body.append(note('视频仅存于当前浏览器，清理浏览器数据前请先保存到设备。'),grid);
        render();
        s.foot.append(button('管理本机存储',async el=>{
            const child=sheet('本机视频存储',el);
            const ids=(await V.media('getAllKeys')).filter(id=>id!==V.configKey),used=new Set();
            function mark(msg){
                if(!msg?.veo||msg.isWithdrawn)return;
                for(const v of msg.veo.versions||[])used.add(v.id);
                used.add(msg.veo.source);used.add(msg.veo.extend?.id);
            }
            for(const c of [...db.characters,...db.groups])for(const m of c.history||[])mark(m);
            for(const m of db.favorites||[])mark(m);
            const free=ids.filter(id=>!used.has(id));
            child.body.append(note('本机共 '+ids.length+' 个视频或首帧文件。聊天和收藏中未引用的有 '+free.length+' 个。'));
            if(free.length)child.submit('清理未引用文件',async()=>{
                if(!await V.confirm('确认清理','已删除聊天或旧备份中的文件可能无法再恢复。','确认清理'))return false;
                for(const id of free)await V.media('delete',id);
            });
        }));
    }
    Object.assign(V,{bubble,actions,paint,play,details,album,roleSettings,preferences});
    document.getElementById('veo-preferences')?.addEventListener('click',e=>preferences(e.currentTarget));
    key()?.addEventListener('click',e=>roleSettings(current(),e.currentTarget));
    document.getElementById('veo-album')?.addEventListener('click',e=>album(current(),e.currentTarget));
})();
