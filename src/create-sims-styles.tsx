import { createRoot } from 'react-dom/client';
import '../scss/app.scss';
import 'bootstrap-icons/font/bootstrap-icons.css';
import './features/sims4-styles/sims4Styles.css';
import { Sims4Styles } from './features/sims4-styles/Sims4Styles';

createRoot(document.getElementById('root')!).render(<Sims4Styles />);
