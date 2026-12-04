import {AsyncLocalStorage} from 'node:async_hooks';

const context = new AsyncLocalStorage();
let firstFailure = true;

function emit(fields) {
 process.stdout.write('RECOVERY_TRACE ' + JSON.stringify(fields) + '\n');
}

export function traceRecoveryOperation(mode, operation, action) {
 return context.run({mode, operation}, action);
}

export function traceRecoveryTransactions(db) {
 const runTransaction = db.runTransaction.bind(db);
 db.runTransaction = async (callback, options) => {
  const operation = context.getStore();
  if (!operation) return runTransaction(callback, options);

  let attempt = 0;
  let callbackReturned = false;
  function report(phase, currentAttempt, outcome, start, error) {
   const code = Number.isInteger(error?.code) ? error.code : null;
   const firstTransportFailure = error && code !== null && firstFailure;
   if (firstTransportFailure) firstFailure = false;
   const elapsedMs = Math.round(performance.now() - start);
   emit({...operation, phase, attempt: currentAttempt, outcome, elapsedMs, ...(error ? {code, firstTransportFailure} : {})});
  }

  async function measure(phase, currentAttempt, action) {
   const start = performance.now();
   try {
    const value = await action();
    report(phase, currentAttempt, 'ok', start);
    return value;
   } catch (error) {
    report(phase, currentAttempt, 'error', start, error);
    throw error;
   }
  }

  const start = performance.now();
  try {
   const result = await runTransaction(async transaction => {
    const currentAttempt = ++attempt;
    callbackReturned = false;
    emit({...operation, phase: 'callback', attempt: currentAttempt, outcome: 'start'});
    const wrapped = new Proxy(transaction, {
     get(target, name) {
      const member = Reflect.get(target, name, target);
      if (name === 'get' || name === 'getAll') {
       return (...args) => measure(name, currentAttempt, () => member.apply(target, args));
      }
      return typeof member === 'function' ? member.bind(target) : member;
     },
    });
    const value = await measure('callback', currentAttempt, () => callback(wrapped));
    callbackReturned = true;
    return value;
   }, options);
   report('transaction-final', attempt, 'ok', start);
   return result;
  } catch (error) {
   report(callbackReturned ? 'after-callback' : 'transaction-final', attempt, 'error', start, error);
   throw error;
  }
 };
 return db;
}
