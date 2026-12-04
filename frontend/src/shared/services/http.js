const base=(import.meta.env?.VITE_API_BASE_URL || '').replace(/\/$/,'');
let token='';
export function setToken(value){token=value||'';}
export function query(params={}){const q=new URLSearchParams(Object.entries(params).filter(([,v])=>v!==undefined&&v!==null&&v!==''));return q.size?'?'+q:'';}
export async function request(path,{method='GET',body,blob=false,allowUnavailable=false,signal}={}){
 const headers={};if(token)headers.Authorization=`Bearer ${token}`;
 if(body!==undefined&&!(body instanceof FormData)){headers['Content-Type']='application/json';body=JSON.stringify(body);}
 const res=await fetch(base+path,{method,body,headers,signal});
 if(blob&&res.ok)return res.blob();
 const data=await res.json().catch(()=>null);
 if(!res.ok&&!(allowUnavailable&&res.status===503&&data?.data)) {if(res.status===401&&token){setToken('');if(typeof window!=='undefined')window.dispatchEvent(new Event('session-expired'));}throw new Error(data?.error?.message||`Request failed (${res.status})`);}
 if(!data||!Object.hasOwn(data,'data'))throw new Error('Unexpected API response');return data;
}
export const get=(path,params,options)=>request(path+query(params),options);
export const post=(path,body)=>request(path,{method:'POST',body});
export const patch=(path,body)=>request(path,{method:'PATCH',body});
export const put=(path,body)=>request(path,{method:'PUT',body});
