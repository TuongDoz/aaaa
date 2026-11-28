let session = null;
let refreshing = null;
const listeners = new Set();
export const subscribe = fn => {listeners.add(fn); return () => listeners.delete(fn)};
export const current = () => session;
export function setSession(next) {session = next; listeners.forEach(fn => fn())}
async function send(path, options = {}, token) {
  const headers = new Headers(options.headers);
  let body = options.body;
  if (body && !(body instanceof FormData)) {headers.set('Content-Type','application/json'); body = JSON.stringify(body)}
  if (token) headers.set('Authorization','Bearer ' + token);
  const response = await fetch('/api/v1' + path,{...options,headers,body,cache:'no-store'});
  const data = response.status === 204 ? null : await response.json().catch(()=>null);
  if (!response.ok) throw Object.assign(new Error(data?.message || ('Yêu cầu thất bại (HTTP ' + response.status + ')')), {status: response.status,requestId:data?.requestId});
  return data;
}
export async function api(path, options = {}) {
  const before = session;
  try {return await send(path,options,before?.accessToken)}
  catch (error) {
    if (error.status !== 401 || !before || path.startsWith('/auth/')) throw error;
    if (session === before) {
      refreshing ??= send('/auth/refresh',{method:'POST',body:{refreshToken:before.refreshToken}})
        .then(tokens=>{if(session===before)setSession({...before,...tokens})})
        .catch(e=>{if(session===before)setSession(null); throw e}).finally(()=>{refreshing=null});
      await refreshing;
    }
    if (session?.accountId !== before.accountId) throw error;
    return send(path,options,session.accessToken);
  }
}
export function params(values) {
  const result = new URLSearchParams(Object.entries(values).filter(([,v])=>v!==undefined && v!==null && v!==''));
  return result.size ? '?' + result : '';
}
