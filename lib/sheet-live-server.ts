import {JWT} from 'google-auth-library';
import {parsePilotSheet,type Pilot} from './sheet-live-preview.ts';
export function livePreviewEnabled(env: NodeJS.ProcessEnv, firebaseMode: string | undefined) {
 return env.VERCEL === '1' && env.VERCEL_ENV === 'preview' &&
  firebaseMode === 'preview' &&
  env.SHEETS_PILOT_READ_ENABLED === 'true' &&
  !env.FIREBASE_AUTH_EMULATOR_HOST && !env.FIRESTORE_EMULATOR_HOST;
}
export async function readPilotSpreadsheet(p:Pilot,raw:string|undefined){
 const credentials=JSON.parse(raw??'');
 if(credentials?.type!=='service_account'||typeof credentials.client_email!=='string'||!/^[A-Za-z0-9._-]+@[A-Za-z0-9.-]+\.iam\.gserviceaccount\.com$/.test(credentials.client_email)||typeof credentials.private_key!=='string'||!credentials.private_key.startsWith('-----BEGIN PRIVATE KEY-----'))throw Error('Invalid Sheets pilot credentials');
 const auth=new JWT({email:credentials.client_email,key:credentials.private_key,scopes:['https://www.googleapis.com/auth/spreadsheets.readonly']});
 const {token}=await auth.getAccessToken();if(!token)throw Error('No Sheets token');
 const url=new URL('https://sheets.googleapis.com/v4/spreadsheets/'+p.spreadsheetId+':getByDataFilter');
 url.searchParams.set('fields','spreadsheetId,sheets(properties(sheetId,title,hidden,sheetType,gridProperties(rowCount,columnCount)),merges,protectedRanges(range,namedRangeId,tableId),data(startRow,startColumn,rowData(values(userEnteredValue,effectiveValue))) )'.replace(/\s/g,''));
 const res=await fetch(url,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({dataFilters:[{gridRange:{sheetId:p.sheetId,startRowIndex:0,endRowIndex:p.lastRow+1,startColumnIndex:0,endColumnIndex:p.columnCount}}],includeGridData:true}),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)});
 if(!res.ok)throw Error('Sheets read unavailable');
 return parsePilotSheet(await res.json(),p);
}
