import type {Home} from '../lib/sakura-life';
import type {BoundOperation} from './sakura-life-ui-controller.mjs';
export type Festival='sakura'|'christmas'|'halloween'|'magic'|null;
export type VillageSnapshot={active:boolean;pending:boolean;policy:{revision:number;festival:Festival;visitsEnabled:boolean}|null;gift:{item:string|null;claimable?:boolean}|null;peer:{owner:string;home:Pick<Home,'shape'|'theme'|'slots'|'pet'>;hearted:boolean}|null};
type Result={discarded:boolean;state?:VillageSnapshot};
export function createVillageSession(operation:BoundOperation):{snapshot():VillageSnapshot;close():void;studentRead():Promise<Result>;teacherRead():Promise<Result>;teacherControl(festival:Festival,visitsEnabled:boolean):Promise<Result>;giftRead():Promise<Result>;giftControl(item:string|null):Promise<Result>;claim():Promise<Result>;visit(owner:string):Promise<Result>;heart():Promise<Result>;leave():void};
