(() => {
    'use strict';
    const service=window.OvoVeoService, running=new Set();
    const defaults={
        positive:'Natural movement, realistic lighting, a continuous handheld shot. No captions.',
        negative:'face distortion, flicker, extra fingers, unwanted text, abrupt cuts',
        rule:'根据当前对话自然分享生活。普通照片仍用原照片格式，视频通话不等于发视频。',
        guide:'结合当前外貌、穿着、地点、天气和情绪，英文写清人物、镜头、连续动作和声音。台词保留原语言，时长内能说完。'
    };
    // The app exports its whole settings object. Keep video credentials out of it.
    const configKey='veo:local-profiles';
    let localSettings={};
    const settings=()=>localSettings;
    async function configure(value){
        await media('put',configKey,value);
        localSettings=value;
    }
    const profile=()=>settings().profiles?.find(p=>p.id===settings().active);
    const role=chat=>({frequency:'自然',mode:'auto',sound:'自动判断',style:'自动',continuity:true,
        self:!!chat.imageFaceLock?.enabled,user:!!chat.userImageFaceLock?.enabled,...chat.veo});
    const uid=()=>crypto.randomUUID?.()||Date.now()+'-'+Math.random().toString(36).slice(2);
    const selected=msg=>msg.veo?.versions?.[msg.veo.index];
    const fail=reason=>{throw new Error(reason)};
    const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
    const present=(chat,msg)=>db.characters.includes(chat)&&chat.history.includes(msg)&&!msg.isWithdrawn;
    const clean=text=>String(text||'').replace(/[\[\]<>]/g,'').trim();
    const requestPattern=/(?:拍|发|录|来|看|要|求|传|给|段).{0,20}(?:视频(?!通话)|短片|vlog)|(?:视频(?!通话)|短片).{0,10}(?:给|发|看)|(?:send|record|show).{0,24}video/i;
    function recent(chat) {
        const all=chat.history||[];
        return all.slice(-30).filter(m=>!m.isWithdrawn&&!m.hiddenFromDisplay&&!m.isContextDisabled&&!m.isThinking&&
            (!m.nodeId||m.nodeId===chat.activeNodeId)&&m.chatView!=='offline');
    }
    function allowed(chat) {
        const r=role(chat), last=recent(chat).findLast(m=>m.role==='user');
        const line=last?.content?.replace(/^\[[^：:]+的消息[：:]/,'')||'';
        const requested=!/(?:不要|不用|别|不想).{0,8}(?:拍|发|视频)/.test(line)&&requestPattern.test(line);
        return r.enabled && (r.proactive||requested);
    }
    function instruction(chat){
        if(!chat||!allowed(chat))return '';
        const p=profile(),r=role(chat);
        if(!p?.model)return '';
        const previous=r.continuity&&recent(chat).findLast(m=>m.veo||m.novelAiImageUrl||/发来的照片\/视频/.test(m.content));
        return [
            '', '需要发可播放的视频时只用此格式，不使用照片/视频指令。每轮至多一条，独立一行：[VEO:出镜标记|简短中文画面描述|英文视频提示词]。',
            '出镜标记只能是 self（'+(chat.realName||'发送者')+'单人）、user（'+(chat.myName||'接收者')+'单人）、both（合拍）、other（风景物品或其他）。字段内不用竖线、方括号、网址。不要把命令放进普通消息。',
            r.proactive?'主动分享频率：'+r.frequency:'只在明确要求时发视频。',
            p.rule??defaults.rule,p.guide??defaults.guide,
            '拍摄风格：'+r.style+'。声音：'+(p.audio===false?'静音':r.sound)+'。'+(r.voice||'')+' '+(r.language||'')+' '+(r.prompt||''),
            previous?'同一场景延续最近画面中的衣着和光线，场景变化则更新：'+clean(previous.veo?.description||previous.content).slice(0,250):''
        ].join('\n');
    }
    function make(chat,description,prompt,subject,extra={}){
        const content='['+(chat.realName||chat.remarkName||'')+'发来的视频：'+clean(description).slice(0,250)+']';
        return {id:'msg_'+uid(),timestamp:Date.now(),role:'assistant',content,parts:[{type:'text',text:content}],
            veo:{description:clean(description).slice(0,250),prompt:prompt.slice(0,3500),subject,state:'pending',versions:[],index:0,...extra}};
    }
    const isCommand=text=>/^\[\s*VEO\s*[:：]/i.test(text);
    function fromReply(chat,text) {
        if(!allowed(chat)||!profile()?.model)return null;
        const m=text.match(/^\[\s*VEO\s*[:：]\s*(self|both|user|other)\s*[|｜]([^|｜\]]+)[|｜]([^\]]+)\]$/i);
        if(!m||!m[2].trim()||!m[3].trim())return null;
        return make(chat,m[2],m[3].trim(),m[1].toLowerCase());
    }
    // Binary data lives outside chat records, backups and model history.
    let connection;
    function openStore(){
        if(!connection)connection=new Promise((resolve,reject)=>{
            const request=indexedDB.open('ovo-veo-files',1);
            request.onupgradeneeded=()=>request.result.createObjectStore('media');
            request.onsuccess=()=>resolve(request.result);
            request.onerror=()=>reject(request.error);
        }).catch(e=>{connection=null;throw e});
        return connection;
    }
    async function media(action,id,value){
        const conn=await openStore();
        return new Promise((resolve,reject)=>{
            const tx=conn.transaction('media',action==='get'||action==='getAllKeys'?'readonly':'readwrite');
            const store=tx.objectStore('media');
            const request=action==='put'?store.put(value,id):action==='getAllKeys'?store.getAllKeys():store[action](id);
            tx.oncomplete=()=>resolve(request.result);
            tx.onabort=()=>reject(tx.error||new Error('无法保存视频，请检查设备剩余空间'));
        });
    }
    function base64(blob){
        return new Promise((resolve,reject)=>{
            const reader=new FileReader();
            reader.onload=()=>resolve(reader.result.split(',')[1]);
            reader.onerror=()=>reject(reader.error);
            reader.readAsDataURL(blob);
        });
    }
    async function inspect(blob){
        if(!blob.size||!/^video\/|^application\/octet-stream/.test(blob.type))fail('结果不是有效视频，请检查视频接口');
        const video=document.createElement('video');
        video.muted=true;video.playsInline=true;video.preload='auto';
        const url=URL.createObjectURL(blob);
        try {
            await new Promise((resolve,reject)=>{
                const timer=setTimeout(()=>reject(new Error('读取视频超时')),15000);
                video.onloadeddata=()=>{clearTimeout(timer);resolve()};
                video.onerror=()=>{clearTimeout(timer);reject(new Error('浏览器无法播放返回的视频'))};
                video.src=url;
            });
            const canvas=document.createElement('canvas');
            canvas.width=288;canvas.height=Math.max(1,Math.min(640,Math.round(288*video.videoHeight/video.videoWidth)));
            canvas.getContext('2d').drawImage(video,0,0,canvas.width,canvas.height);
            return {seconds:Number.isFinite(video.duration)?Math.max(1,Math.round(video.duration)):8,ratio:video.videoWidth>video.videoHeight?'16:9':'9:16',
                cover:canvas.toDataURL('image/jpeg',.76)};
        } finally {URL.revokeObjectURL(url);}
    }
    function plan(chat,msg,p) {
        const caps=service.validate(p),r=role(chat),v=msg.veo;
        if(!r.enabled) fail('请先在本聊天的 Veo 视频消息设置中开启发送');
        const locks={};
        const refs=[];
        for(const [who,key] of [['self','imageFaceLock'],['user','userImageFaceLock']]){
            const active=r.mode!=='text'&&!v.source&&!v.extend&&r[who]&&(v.subject===who||v.subject==='both');
            const list=r[who+'Refs']?.length?r[who+'Refs']:[chat[key]?.referenceImage];
            locks[key]={enabled:!!active,referenceImage:list[0]};
            if(!active)continue;
            if(!list[0])fail('请先设置'+(who==='self'?'角色':'本人')+'的锁脸参考图');
            for(const image of list)refs.push({subject:who,referenceImage:image});
        }
        const mode=v.extend?'extend':v.source?'image':r.mode==='frame'?'frame':!refs.length?'text':
            (caps.refs&&v.subject!=='both'?'ref':'frame');
        if(mode==='extend'&&!caps.extend)fail('当前模型不支持续拍');
        if(['ref','image','frame'].includes(mode)&&!caps.frames)fail('当前地址不支持直接传图，请选择文字模式或换用支持图片的地址');
        if(r.mode==='ref'&&refs.length&&mode==='frame')fail('当前组合不支持直接锁脸，请改为智能判断或先生成图片');
        let attempt;
        if(mode==='frame'){
            const providers=getImageProviderOrder().filter(isImageProviderConfigured);
            attempt=OvoFaceLock.captureAttempts({...chat,...locks},v.subject,providers).find(a=>{
                const count=a.settings._faceLock?.references.length||0;
                return !count||(count===1?OvoFaceLock.supported:OvoFaceLock.supportsTwoReferences)(a.provider,a.settings);
            });
            if(!attempt)fail('请先设置支持本次人物参考的生图服务');
        }
        const sound=p.audio===false?'Silent video, no audio.':
            {'角色说话':'Spoken dialogue in character.','仅环境音':'Ambient sound only. No voices or music.','静音':'Silent video, no audio.'}[r.sound];
        const negative=v.preset?.negative??p.negative??defaults.negative;
        const prompt=[v.prompt,v.preset?.positive??p.positive??defaults.positive,r.prompt,r.style!=='自动'?r.style:'',sound,
            p.audio===false||['静音','仅环境音'].includes(r.sound)?'':[r.language,r.voice].filter(Boolean).join(' '),
            mode==='ref'?'Keep the person identical to the reference photos.':'',
            !caps.audio&&negative?'Avoid: '+negative:''].filter(Boolean).join('\n');
        const job={profile:p.id,endpoint:caps.start,mode,prompt,negative,ratio:v.extend?.ratio||p.ratio||'9:16',
            seconds:mode==='ref'?8:Number(p.seconds)||8,mute:r.sound==='静音'||p.audio===false};
        return {job,caps,refs,attempt};
    }
    function redraw(chat,msg){
        document.dispatchEvent(new CustomEvent('ovo-veo-change',{detail:chat.id}));
        if(currentChatId!==chat.id||currentChatType!=='private')return;
        for(const tile of document.querySelectorAll('#message-area .ovo-veo-clip')){
            if(tile.closest('.message-wrapper')?.dataset.id===msg.id)V.paint(tile,chat,msg);
        }
    }
    async function persist(chat,msg){
        if(!present(chat,msg))fail('消息已经移除');
        redraw(chat,msg);
        if(!await saveCharacter(chat.id))fail('未能保存视频任务，请检查设备存储');
    }
    function safe(error,p){
        let reason=String(error?.message||error||'视频生成失败');
        if(p?.key)reason=reason.replaceAll(p.key,'***');
        return reason.replace(/https?:\/\/\S+|Bearer\s+\S+|sk-[\w-]+/gi,'***').slice(0,200);
    }
    async function finish(chat,msg,p,response){
        const v=msg.veo,job=v.job;
        for(let i=0; i<180 && present(chat,msg); i++){
            if(!response)response=await service.query(p,job.id);
            const output=service.read(response);
            response=null;
            if(output.failure){delete v.job;fail(output.failure);}
            if(output.id&&!job.id){
                job.id=String(output.id);
                await persist(chat,msg);
            }
            if(output.blob||output.url||output.content){
                const blob=await service.download(p,output,job.id);
                const info=await inspect(blob);
                if(!present(chat,msg))return;
                const id=uid();
                await media('put',id,{blob,cover:info.cover});
                v.versions.push({id,seconds:info.seconds,ratio:info.ratio,size:blob.size,time:Date.now(),prompt:job.prompt,
                    negative:job.negative,endpoint:job.endpoint,quality:p.quality,mute:job.mute});
                v.index=v.versions.length-1;
                v.state='ready';delete v.job;delete v.error;
                await persist(chat,msg);
                return;
            }
            if(!job.id)fail('服务没有返回任务编号，请先查账单再决定是否重试');
            await wait(5000);
        }
        fail('等待超时，稍后可以继续查询，不会重新生成');
    }
    function countToday(chat){
        return (chat.veoUsage||[]).filter(t=>new Date(t).toDateString()===new Date().toDateString());
    }
    async function start(chat,msg,automatic=false,resuming=false){
        if(running.has(msg.id)||!present(chat,msg))return;
        const v=msg.veo;
        running.add(msg.id);
        let p,confirmed=false;
        try {
            if(resuming||v.job?.id){
                if(!v.job?.id)fail('上次提交中断，没有收到任务编号。请先核对服务商账单');
                p=settings().profiles?.find(entry=>entry.id===v.job.profile);
                if(!p||service.validate(p).start!==v.job.endpoint)fail('请恢复提交任务时的地址和模型再查进度');
                v.state='busy';delete v.error;redraw(chat,msg);
                await finish(chat,msg,p);
                return;
            }
            p=profile();
            if(!p)fail('请先在接口设置的生图服务里配置 Veo');
            const {job,caps,refs,attempt}=plan(chat,msg,p);
            const limit=Number(role(chat).limit??3);
            if(limit&&countToday(chat).length>=limit)fail('已达到这个聊天今天的生成上限');
            const inspectOp=globalThis.ApiCallInspector?.operation();
            const sendsMedia=job.mode!=='text';
            if(automatic&&(sendsMedia||v.state!=='pending'||!role(chat).auto))return;
            if(!automatic){
                const note=[v.error||'',v.description,'本次将向 '+new URL(p.url).host+' 发送视频描述，服务商可能收费。',
                    sendsMedia?(v.extend?'将发送这段视频用于续拍。':job.mode==='frame'?
                        '先用 '+IMAGE_PROVIDERS[attempt.provider].label+' 生图'+(refs.length?'，会发送锁脸参考图':'')+'，再将首帧发给视频服务。会产生额外生图费用。':
                        job.mode==='ref'?'将发送 '+refs.length+' 张锁脸参考图。':'将发送选中的图片作为开头。'):'',
                    caps.upload&&sendsMedia?'该服务使用 kieai.redpandaai.co 上传图片，上传时会使用本配置的密钥。':'',
                    job.mode==='ref'&&caps.kind==='cloud'?'直接参考人物时生成 8 秒视频。':''].filter(Boolean).join('\n');
                if(!await V.confirm('确认生成视频',note,'开始生成'))return;
            }
            if(!present(chat,msg)||profile()!==p)return;
            confirmed=true;
            const today=countToday(chat);
            if(limit&&today.length>=limit)fail('今日生成次数已用完');
            p={...p,inspectOp,inspectChat:chat,inspectMsg:msg.id,inspectTrigger:automatic?'自动生成':v.extend?'手动续拍':'手动生成'};
            v.job=job;v.state='busy';delete v.error;
            chat.veoUsage=[...today,Date.now()];
            await persist(chat,msg);
            let images=[],video;
            if(v.extend){
                const file=await media('get',v.extend.id);
                if(!file)fail('本机找不到原视频');
                video=await base64(file.blob);
            }else if(v.source){
                const file=await media('get',v.source);
                if(!file)fail('本机找不到起始图片');
                images=[await OvoFaceLock.resolveReference({referenceImage:file.blob})];
            }else if(job.mode==='ref'){
                images=await Promise.all(refs.slice(0,3).map(ref=>OvoFaceLock.resolveReference(ref)));
            }else if(attempt){
                const result=await generateImageDispatch('Opening still frame. '+job.prompt,null,[attempt],{ path:'视频 › 生成首帧', op:inspectOp, chat, messageId:msg.id });
                images=[await OvoFaceLock.resolveReference({referenceImage:result.imageUrl})];
            }
            if(!present(chat,msg))return;
            const result=await service.submit(p,job,images,video);
            await finish(chat,msg,p,result);
        } catch(error) {
            if(!present(chat,msg))return;
            if(!v.job?.id)delete v.job;
            v.state=v.job?'paused':'failed';
            v.error=safe(error,p);
            if(v.error==='Failed to fetch')v.error='连接失败，服务可能不允许网页直接访问。请先核对任务记录。';
            if(!automatic&&!resuming&&!confirmed&&!v.job){
                if(selected(msg))v.state='ready';
                V.explain?.(v.error);
            }
            redraw(chat,msg);
            await saveCharacter(chat.id);
        } finally {running.delete(msg.id);}
    }
    async function resume(){
        try{localSettings=(await media('get',configKey))||{}}
        catch{showToast('本机无法读取 Veo 设置，暂时不能保存视频');return}
        for(const chat of db.characters||[])for(const msg of chat.history||[]){
            if(msg.veo?.state==='busy'&&!msg.veo.shared)void start(chat,msg,false,true);
        }
    }
    function favorite(msg){
        const item=selected(msg);
        if(!item||msg.isWithdrawn)return {};
        const {id,seconds,ratio,size,mute}=item;
        return {veo:{description:msg.veo.description,shared:true,state:'ready',versions:[{id,seconds,ratio,size,mute}],index:0}};
    }
    function forward(msg,target,name){
        const ref=favorite(msg);
        if(!ref.veo)return;
        Object.assign(target,ref);
        target.content='['+name+'发来的视频：'+ref.veo.description+']';
        target.parts=[{type:'text',text:target.content}];
    }
    const V=window.OvoVeo={settings,configure,configKey,profile,defaults,role,uid,instruction,isCommand,fromReply,make,media,selected,
        start,plan,redraw,persist,resume,forward,favorite,countToday,safe,inspect,
        auto(chat,msg){if(role(chat).auto)setTimeout(()=>start(chat,msg,true),0)}};
})();
