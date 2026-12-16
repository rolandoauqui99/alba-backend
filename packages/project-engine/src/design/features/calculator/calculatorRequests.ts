import {createSignal} from '../../project/signal.js';

/** Lets a menu or a shortcut ask for the calculator without knowing who shows it. */
const requested=createSignal();
export const requestCalculator=():void=>requested.emit();
export const onCalculatorRequest=requested.subscribe;
