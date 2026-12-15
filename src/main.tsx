import { render } from 'preact';
import './styles.css';
import { App } from './ui/App';
import { start } from './game/engine';

render(<App />, document.getElementById('app')!);
start();
