import {get,post} from '../../../shared/services/http.js';
export const profiles={create:file_id=>post('/api/profiles',{file_id}),list:()=>get('/api/profiles'),detail:id=>get(`/api/profiles/${id}`)};
