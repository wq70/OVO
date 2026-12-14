// Each adapter submits once. Task polling and content downloads never call a create endpoint.
(() => {
    'use strict';
    const fail = message => { throw new Error(message); };
    function address(value) {
        let url;
        try { url = new URL(value); } catch { fail('请填写完整的视频接口地址'); }
        if (url.username || url.password || url.search || url.hash ||
            !(url.protocol === 'https:' || (url.protocol === 'http:' && /^(localhost|127\.0\.0\.1)$/.test(url.hostname)))) {
            fail('请使用安全的 https 地址，密钥单独填写');
        }
        return url;
    }
    function route(p) {
        const url = address(p.url), path = url.pathname.replace(/\/+$/, '');
        const cloud = /(^|[-.])aiplatform\.googleapis\.com$/.test(url.hostname) || /\/publishers\/google/.test(path);
        const relay = /\/v1\/video\/create$/.test(path);
        const kie = url.hostname === 'api.kie.ai' || /\/api\/v1\/jobs/.test(path);
        const google = /\/v1beta(?:\/|$)|:predictLongRunning$/.test(path);
        const kind = cloud ? 'cloud' : kie ? 'kie' : google ? 'google' : relay ? 'relay' : 'videos';
        const prefix = path.replace(cloud ? /\/models(?:\/[^/]+)?$/ : kie ? /\/api(?:\/v1(?:\/jobs(?:\/createTask)?)?)?$/ :
            google ? /\/v1beta(?:\/models(?:\/[^/]+)?)?$/ : /\/v1(?:\/videos|\/models|\/video\/create)?$/, '');
        const base = url.origin + prefix;
        const model = encodeURIComponent((p.model || '').replace(/^models\//,''));
        const start = cloud ? base + '/models/' + model + ':predictLongRunning'
            : kie ? base + '/api/v1/jobs/createTask'
            : google ? base + '/v1beta/models/' + model + ':predictLongRunning' : base + (relay?'/v1/video/create':'/v1/videos');
        const has31 = /veo[-_. ]?3[-_. ]?1/i.test(p.model);
        const refs = (cloud || google || kie) && has31 && !/lite/i.test(p.model);
        return {kind, base, start, refs, extend:cloud && refs, upload:kie && url.hostname === 'api.kie.ai',
            frames: !relay && (!kie || url.hostname === 'api.kie.ai'), audio:cloud || google,
            durations:cloud || google ? [4,6,8] : [], quality:cloud || google ? ['720p','1080p'] : []};
    }
    function validate(p) {
        const r = route(p);
        if (!p.key?.trim() || !p.model?.trim()) fail('请在生图服务里设置 Veo 密钥和模型');
        if (r.kind==='cloud' && !/\/projects\/[^/]+\/locations\/[^/]+\/publishers\/google$/.test(r.base))
            fail('请粘贴包含项目和地区的谷歌云完整模型地址');
        if (address(p.url).hostname==='generativelanguage.googleapis.com')
            fail('谷歌原来的 Veo 预览服务已关闭，请使用谷歌云正式版地址');
        return r;
    }
    const keyHeaders = (p,kind) => kind==='google' ? {'x-goog-api-key':p.key} : {Authorization:'Bearer '+p.key};
    async function request(p, url, body, kind=route(p).kind) {
        const headers=keyHeaders(p,kind);
        const opts={headers, credentials:'omit', referrerPolicy:'no-referrer', redirect:'error', signal:AbortSignal.timeout(120000)};
        if(body) {
            opts.method='POST';
            if(body instanceof FormData) opts.body=body;
            else {headers['Content-Type']='application/json';opts.body=JSON.stringify(body);}
        }
        const upload = url.includes('file-base64-upload');
        const query = !body || !!body.operationName;
        const action = upload ? '上传参考图片' : url.endsWith('/models') ? '读取模型列表' : query ? '查询任务进度' : '提交生成';
        opts.ovoTrace = { path: '视频 › ' + (p.testOnly ? '测试 › ' : '') + action, model:p.model, op:p.inspectOp, chat:p.inspectChat, messageId:p.inspectMsg, trigger:p.inspectTrigger, taskId:p.inspectTask, query:query || upload };
        const res=await fetch(url,opts);
        if (!res.ok){
            const hint={401:'，请检查密钥或访问令牌',403:'，请检查使用权限',404:'，请检查地址与模型',429:'，请检查额度或稍后再试'}[res.status]||'';
            let detail='';
            if(p.testOnly && res.headers.get('content-type')?.includes('json')){
                const data=await res.json().catch(()=>null);
                const message=data?.error?.message||data?.message||data?.msg;
                if(typeof message==='string')detail='\n'+message.replaceAll(p.key,'***').replace(/data:\S+/g,'[文件]').slice(0,180);
            }
            fail('服务返回 '+res.status+hint+detail);
        }
        if (/^(video\/|application\/octet-stream)/.test(res.headers.get('content-type')||'')) return res.blob();
        let data;
        try {data=await res.json();} catch {fail('没有收到可识别的视频结果');}
        if (!data || data.error || Number(data.code)>=400) fail(String(data?.error?.message || data?.msg || '服务拒绝了这次请求').slice(0,180));
        return data;
    }
    async function models(p) {
        const r=route(p);
        if (r.kind==='cloud') return ['veo-3.1-generate-001','veo-3.1-fast-generate-001','veo-3.1-lite-generate-001'];
        if (r.kind==='kie') return ['veo-3-1'];
        if(!p.key) fail('请先填写密钥');
        const response=await request(p,r.base+(r.kind==='google'?'/v1beta/models':'/v1/models'));
        const all=response.models||response.data||response;
        if (!Array.isArray(all)) fail('没有模型列表，请手动填写');
        const names=all.map(o=>String(o.id||o.name||o).replace(/^models\//,'')).filter(name=>/veo/i.test(name));
        if (!names.length) fail('列表里没有 Veo，可手动填写模型名');
        return [...new Set(names)];
    }
    async function submit(p,job,images,video) {
        p={...p,inspectOp:p.inspectOp || job.id || globalThis.ApiCallInspector?.operation()};
        const r=validate(p), model=p.model, prompt=job.prompt;
        const ratio=job.ratio, reference=job.mode==='ref';
        let payload;
        if (r.kind==='relay') {
            payload={model,prompt,aspect_ratio:ratio};
        } else if (r.kind==='videos') {
            payload={model,prompt,aspect_ratio:ratio};
            if(images.length){
                const form=new FormData();
                for(const [k,v] of Object.entries(payload)) form.append(k,v);
                const image=await (await fetch(images[0].dataUrl)).blob();
                form.append('input_reference',image,'frame.'+image.type.split('/')[1]);
                payload=form;
            }
        } else if (r.kind==='kie') {
            const urls=[];
            for(const image of images){
                if(!r.upload) fail('这个地址不支持直接上传首帧');
                const result=await request(p,'https://kieai.redpandaai.co/api/file-base64-upload',
                    {base64Data:image.dataUrl,uploadPath:'images/veo'});
                const u=result.data?.downloadUrl;
                if(!/^https:\/\//i.test(u)) fail('参考图上传失败');
                urls.push(u);
            }
            payload={model,input:{prompt,aspect_ratio:ratio,generation_type:!urls.length?'TEXT_2_VIDEO':
                reference?'REFERENCE_2_VIDEO':'FIRST_AND_LAST_FRAMES_2_VIDEO',...(urls.length?{image_urls:urls}:{})}};
        } else {
            const pack=img=>({bytesBase64Encoded:img.data,mimeType:img.mimeType});
            const instance={prompt};
            if (video) instance.video={mimeType:'video/mp4',bytesBase64Encoded:video};
            else if(reference) instance.referenceImages=images.map(img=>({image:pack(img),referenceType:'asset'}));
            else if(images.length) instance.image=pack(images[0]);
            const parameters={aspectRatio:ratio,sampleCount:1,durationSeconds:video?7:reference?8:job.seconds,
                resolution:video?'720p':p.quality||'720p',generateAudio:!job.mute};
            if (job.negative) parameters.negativePrompt=job.negative;
            payload={instances:[instance],parameters};
        }
        return request(p,r.start,payload);
    }
    function query(p,id) {
        p={...p,inspectTask:id};
        const r=validate(p), encoded=encodeURIComponent(id);
        if(r.kind==='cloud') return request(p,r.start.replace(/:predictLongRunning$/,':fetchPredictOperation'),{operationName:id});
        if(r.kind==='google'){
            if(!/^(?:models\/[\w.-]+\/)?operations\/[\w.-]+$/.test(id)) fail('无法识别任务编号');
            return request(p,r.base+'/v1beta/'+id);
        }
        if(r.kind==='kie') return request(p,r.base+'/api/v1/jobs/recordInfo?taskId='+encoded);
        if(r.kind==='relay') return request(p,r.base+'/v1/video/query?id='+encoded);
        return request(p,r.start+'/'+encoded);
    }
    function read(result) {
        if (result instanceof Blob) return {blob:result};
        const d=result.data && !Array.isArray(result.data) && typeof result.data==='object'?result.data:result;
        const id=d.taskId||d.task_id||d.id||d.name||result.id;
        const state=String(d.status||d.state||'').toLowerCase();
        if (/^(pending|queued|submitted|processing|running|in_progress|waiting|generating)$/.test(state))return {id};
        if(/^(fail(ed|ure)?|error|cancelled|canceled|expired|rejected)$/.test(state)||d.error||d.response?.raiMediaFilteredCount)
            return {failure:d.failMsg||d.error?.message||d.message||'服务未能生成视频'};
        let out=d.result||{};
        if(d.resultJson)try{out=JSON.parse(d.resultJson);}catch{}
        const video=d.response?.videos?.[0]||d.response?.generateVideoResponse?.generatedSamples?.[0]?.video||
            d.generatedVideos?.[0]?.video||d.videos?.[0]||d.output?.[0]?.video||d.data?.[0]||d.video;
        const bytes=video?.bytesBase64Encoded||video?.videoBytes||video?.b64_json||d.b64_json;
        if(bytes) return {blob:new Blob([Uint8Array.from(atob(bytes),v=>v.charCodeAt(0))],{type:'video/mp4'})};
        const url=video?.uri||video?.url||video?.video_url||d.video_url||d.videoUrl||d.url||out.resultUrls?.[0]||
            out.video_url||out.url||d.resultUrls?.[0]||(typeof video==='string'?video:'');
        if(url) return {url,id};
        if(d.done===true || /^(completed|succeeded|success|done)$/.test(state)) return {content:true,id};
        return {id};
    }
    async function download(p,result,id) {
        const r=route(p);
        if (result.blob) return result.blob;
        if (!result.url && (r.kind!=='videos'||!id)) fail('任务已结束，但没有返回视频文件');
        const url=new URL(result.url||r.start+'/'+encodeURIComponent(id)+'/content',r.base+'/');
        const same=url.origin===new URL(r.base).origin;
        if ((url.protocol!=='https:' && !same) || url.username || url.password) fail('视频地址无效');
        const headers=same && (!result.url || r.kind==='google' || url.pathname.includes('/videos/'))?keyHeaders(p,r.kind):{};
        const response=await fetch(url,{ovoTrace:{ path:'视频 › 下载结果', taskId:id, op:p.inspectOp, chat:p.inspectChat },headers,credentials:'omit',redirect:Object.keys(headers).length?'error':'follow',
            referrerPolicy:'no-referrer',signal:AbortSignal.timeout(120000)});
        if (!response.ok) fail('下载视频失败，请稍后继续查询');
        return response.blob();
    }
    // Settings tests are deliberately separate from character history and media storage.
    // A task with an ID can only be queried here. Another paid submission needs a new attempt.
    async function testVideo(attempt,active,progress) {
        const {job,images}=attempt;
        const config={...attempt.config,testOnly:true};
        let result;
        if(!attempt.id){
            progress('正在提交…');
            result=await submit(config,job,images);
        }
        for(let i=0;i<180&&active();i++){
            if(!result)result=await query(config,attempt.id);
            if(!active())return;
            const output=read(result);
            if(output.failure){
                delete attempt.id;
                fail(output.failure);
            }
            if(!attempt.id&&output.id)attempt.id=String(output.id);
            if(output.blob||output.content||output.url){
                progress('正在读取视频…');
                return download(config,output,attempt.id);
            }
            if(!attempt.id)fail('没有收到任务编号。请先核对服务商的生成记录，再决定是否重试。');
            const state=result.data?.status||result.data?.state||result.status||result.state;
            progress(/^(queued|waiting|submitted|pending)$/i.test(state)?'等待生成…':'生成中…');
            result=null;
            await new Promise(resolve=>setTimeout(resolve,5000));
        }
        if(active())fail('等待超时，可以继续查询原任务。');
    }
    window.OvoVeoService={route,validate,models,submit,query,read,download,testVideo};
})();
