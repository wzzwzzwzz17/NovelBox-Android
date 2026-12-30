import { render } from 'preact';
import './styles/app.css';
import { App } from './components/App';

const rootEl = document.getElementById('app');
if (rootEl) {
  render(<App />, rootEl);
}
