import './devLog';
import './dracoSetup';
import { createRoot } from 'react-dom/client';
import '../scss/app.scss';
import 'bootstrap-icons/font/bootstrap-icons.css';
import { Sims4Comparison } from './features/sims4-comparison/Sims4Comparison';

createRoot(document.getElementById('root')!).render(<Sims4Comparison />);
