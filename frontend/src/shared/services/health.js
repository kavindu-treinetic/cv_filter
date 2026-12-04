import {get} from './http.js';export const health=()=>get('/api/health',{}, {allowUnavailable:true});
