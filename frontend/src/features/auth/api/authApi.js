import {get,post} from '../../../shared/services/http.js';
export const auth={signup:b=>post('/api/auth/signup',b),login:b=>post('/api/auth/login',b),me:()=>get('/api/auth/me')};
