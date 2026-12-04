// Local rehearsal UI contract. No HTTP, Firebase SDK, authentication or hosted route.
// The injected operation is trusted and must bind a verified synthetic actor server-side.
const scopes = Object.freeze({life:'life-read',profile:'profile-read',village:'village-read'});
const isRevision = value => Number.isSafeInteger(value) && value >= 0;
const copy = value => structuredClone(value);
function validate(scope, value) {
  if (!value || !isRevision(value.revision)) throw Error('Invalid revision response');
  if (scope === 'life' && (!value.home || !value.garden || typeof value.shared !== 'boolean')) throw Error('Invalid life response');
  if (scope === 'profile' && (typeof value.animal !== 'string' || !value.slots || !value.config)) throw Error('Invalid profile response');
  if (scope === 'village' && (typeof value.visitsEnabled !== 'boolean' || ![null,'sakura','christmas','halloween','magic'].includes(value.festival))) throw Error('Invalid village response');
}
export function createRehearsalUiAdapter(operation) {
  if (typeof operation !== 'function') throw TypeError('Trusted synthetic operation required');
  let active = true, pending = false;
  const state = {life:null,profile:null,village:null};
  function clear() { for (const key of Object.keys(state)) state[key] = null; }
  function snapshot() { return copy({active,pending,...state}); }
  async function run(scope, action, mutation) {
    if (!active) throw Error('Session closed');
    if (pending) throw Error('Operation pending');
    if (mutation && !state[scope]) throw Error('Load current revision first');
    const request = copy(mutation ? {...action,revision:state[scope].revision} : action);
    const previous = state[scope]?.revision;
    pending = true;
    try {
      const result = await operation(request);
      if (!active) return {discarded:true};
      validate(scope,result);
      if (previous !== undefined && result.revision < previous) throw Error('Stale response');
      state[scope] = copy(result);
      return {discarded:false,state:copy(state[scope])};
    } catch (error) {
      if (!active) return {discarded:true};
      // Failure may be ambiguous (write might have committed). Never replay a write.
      clear(); throw error;
    } finally { pending = false; }
  }
  return Object.freeze({
    snapshot,
    close(){ active=false;clear(); },
    load(scope){ if (!Object.hasOwn(scopes,scope)) throw Error('Unsupported scope');return run(scope,{kind:scopes[scope]},false); },
    home(change){return run('life',{kind:'life-home',change},true);},
    garden(change){return run('life',{kind:'life-garden',change},true);},
    sharing(enabled){if(typeof enabled!=='boolean')throw Error('Explicit consent required');return run('life',{kind:'life-sharing',enabled},true);},
    animal(animal){return run('profile',{kind:'profile-animal',animal},true);},
    equip(item){return run('profile',{kind:'profile-equip',item},true);},
    resetProfile(){return run('profile',{kind:'profile-reset'},true);},
    villageControl(festival,visitsEnabled){if(typeof visitsEnabled!=='boolean')throw Error('Explicit visit policy required');return run('village',{kind:'village-control',festival,visitsEnabled},true);}
  });
}
