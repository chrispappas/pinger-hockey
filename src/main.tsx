import { render } from 'preact';
import './styles.css';
import { App } from './ui/App';
import { start } from './game/engine';
import { initRouter, routerStarted } from './router';
import { initInstall } from './install';

initRouter();
initInstall();
render(<App />, document.getElementById('app')!);
start();
routerStarted();
