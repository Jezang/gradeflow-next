export const PWA_MANIFEST_CONFIG={
 name:'GradeFlow Next — Sakura Classroom',
 shortName:'GradeFlow',
 description:'ระบบตรวจงาน BY T.Je สำหรับครูและนักเรียน',
 startUrl:'/workspace',
 scope:'/',
 display:'standalone' as const,
 backgroundColor:'#fff9f5',
 themeColor:'#a34165',
 lang:'th',
 icons:[
  {src:'/icons/icon-192.png',sizes:'192x192',type:'image/png',purpose:'any' as const},
  {src:'/icons/icon-512.png',sizes:'512x512',type:'image/png',purpose:'any' as const},
  {src:'/icons/icon-512.png',sizes:'512x512',type:'image/png',purpose:'maskable' as const},
 ],
};

// Explicit V1.5 safety contract (No App-Managed Grade Cache):
// The app never stores grades in browser storage and registers no runtime SW caching APIs/grades.
// Note: Browser HTTP cache and internal Firebase SDK memory cache are separate platform layers.
export const PWA_CACHE_POLICY={
 policyLabel:'no-app-managed-grade-cache' as const,
 storeGradesInBrowserStorage:false as const,
 cacheAuthenticatedApiResponses:false as const,
 registerRuntimeServiceWorker:false as const,
 sensitivePathPrefixes:['/api/','/student','/staff'] as const,
 sensitiveHosts:['firestore.googleapis.com','identitytoolkit.googleapis.com','securetoken.googleapis.com'] as const,
} as const;

export function isSensitivePwaPath(pathname:string):boolean{
 const clean=pathname.trim().toLowerCase();
 return PWA_CACHE_POLICY.sensitivePathPrefixes.some(prefix=>clean===prefix||clean.startsWith(prefix));
}

export type InstallGuidance='installed'|'native-prompt'|'ios-safari-guide'|'unsupported';

export function detectInstallGuidance(input:{
 userAgent:string;
 isStandalone:boolean;
 hasDeferredPrompt:boolean;
}):InstallGuidance{
 if(input.isStandalone)return 'installed';
 if(input.hasDeferredPrompt)return 'native-prompt';
 const ua=input.userAgent||'';
 const isIos=/iPhone|iPad|iPod/i.test(ua);
 const isSafari=/Safari/i.test(ua)&&!/CriOS|FxiOS|EdgiOS/i.test(ua);
 if(isIos&&isSafari)return 'ios-safari-guide';
 return 'unsupported';
}
