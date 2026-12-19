import { createRoot } from 'react-dom/client';
import '../scss/app.scss';
import 'bootstrap-icons/font/bootstrap-icons.css';
import { Sims4Celebrities } from './features/sims4-celebrities/Sims4Celebrities';

createRoot(document.getElementById('root')!).render(<Sims4Celebrities />);
