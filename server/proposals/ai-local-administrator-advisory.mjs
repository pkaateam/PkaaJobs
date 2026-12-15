// AI-R02-A: explicit offline composition only; never mounted on a live route.
import {createAdministratorModelAdvisory} from './ai-administrator-advisory.mjs';
import {localGuidanceProvider} from './ai-local-guidance-model.mjs';
export function createLocalAdministratorModelAdvisory({enabled=false,admitFreeRequest,timeoutMs=1000}={}){
 return createAdministratorModelAdvisory({enabled,admitFreeRequest,timeoutMs,provider:localGuidanceProvider});
}
