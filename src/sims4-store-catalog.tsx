import { createRoot } from 'react-dom/client';
import '../scss/app.scss';
import 'bootstrap-icons/font/bootstrap-icons.css';
import { Sims4StoreCatalog } from './features/sims4-store-catalog/Sims4StoreCatalog';

createRoot(document.getElementById('root')!).render(<Sims4StoreCatalog />);
