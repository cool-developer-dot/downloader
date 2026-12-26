import type { NavigationTarget } from '@/navigation';
import { routePaths } from '@/navigation';

/** Guide screen 53 on one video or song. */
export const trimHref = (id: string): NavigationTarget => ({ pathname: routePaths.playerTrim, params: { id } }) as NavigationTarget;
