import { render } from 'preact';
import './styles.css';
import { App } from './ui/App';
import { start } from './game/engine';
import { initMusic } from './game/music';
import { initRouter, routerStarted } from './router';
import { initInstall } from './install';
import { initDebug } from './debug';

initDebug();
initRouter();
initInstall();
render(<App />, document.getElementById('app')!);
start();
routerStarted();
initMusic();
