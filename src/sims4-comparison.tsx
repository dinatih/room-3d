import './devLog';
import './dracoSetup';
import { createRoot } from 'react-dom/client';
import '../scss/app.scss';
import { Sims4Comparison } from './features/sims4-comparison/Sims4Comparison';

const root = document.getElementById('root')!;
createRoot(root).render(<Sims4Comparison duoPage={root.hasAttribute('data-sims4-duos')} />);
