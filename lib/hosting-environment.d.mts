export function cloudRunQaProject(env: NodeJS.ProcessEnv): string | undefined;
export function cloudRunQaRuntime(env: NodeJS.ProcessEnv): boolean;
export function firebaseHostingMode(env: NodeJS.ProcessEnv): 'preview' | 'production' | 'emulator' | 'disabled';
