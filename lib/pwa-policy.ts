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

// Explicit V1.5 safety contract: never cache authenticated grade/student payloads in browser storage or SW.
export const PWA_CACHE_POLICY={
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
