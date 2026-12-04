import {get,post} from '../../../shared/services/http.js';
export const jobs={list:params=>get('/api/jobs',params),detail:id=>get(`/api/jobs/${id}`),apply:(id,profile_id)=>post(`/api/jobs/${id}/apply`,{profile_id})};
