import type {Home,LifeAction} from '../lib/sakura-life';
import type {Garden,Seed} from '../lib/sakura-life-garden';
import type {AvatarConfig} from '../lib/avatar-studio';
export type LifeSnapshot={status:string;error:boolean;life:{revision:number;home:Home;garden:Garden;shared:boolean}|null;profile:{revision:number;animal:AvatarConfig['animal'];slots:Record<string,string>;config:AvatarConfig}|null};
export type BoundOperation=(action:Record<string,unknown>)=>Promise<unknown>;
export function createLifeController(bind:(session:string)=>BoundOperation,notify?:(snapshot:LifeSnapshot)=>void):{snapshot():LifeSnapshot;open(session:string):Promise<boolean>;reload():Promise<boolean>;close():void;home(change:LifeAction):Promise<boolean>;garden(change:{kind:'plant';plot:number;seed:Seed}|{kind:'water'|'harvest'|'clear';plot:number}):Promise<boolean>;sharing(enabled:boolean):Promise<boolean>;animal(animal:AvatarConfig['animal']):Promise<boolean>;equip(item:string):Promise<boolean>;resetProfile():Promise<boolean>};
