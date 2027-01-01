import { createRoot } from 'react-dom/client';
import 'bootstrap/dist/css/bootstrap.min.css';
import './apartmentPlanPrint.css';
import { DOOR_SWINGS } from '../floorData';
import { APARTMENT_AREA_M2, APARTMENT_OPENINGS, APARTMENT_ROOMS } from './apartmentPlanData';
import {
  areaLabel, CONCRETE_TRACE_COLOR, createApartmentPlanCanvas, DOOR_SWING_COLOR, formatCm,
  OPENING_COLOR, PLAN_WIDTH_CM, PLASTER_COLOR,
} from './apartmentPlanDraw';

const SCALE = 50;
const paperMm = (cm: number) => cm * 10 / SCALE;
const plan = createApartmentPlanCanvas(true);
const formatAngle = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });

function ApartmentPlanPrint() {
  return (
    <>
      <div className="print-toolbar d-print-none d-flex align-items-center justify-content-end px-3 py-2">
        <button type="button" className="btn btn-dark btn-sm" onClick={() => window.print()}>
          Imprimer / Enregistrer en PDF
        </button>
      </div>
      <main className="plan-sheet mx-auto">
        <header className="border-bottom pb-3 mb-4">
          <p className="mb-1 text-uppercase fw-semibold plan-kicker">Plan coté · 1:{SCALE}</p>
          <h1 className="mb-1">Appartement</h1>
          <p className="mb-0 text-body-secondary">D’après le modèle du studio de Damien</p>
        </header>
        <div className="plan-content d-flex align-items-start">
          <figure className="plan-figure mb-0" style={{ width: `${paperMm(PLAN_WIDTH_CM)}mm` }}>
            <figcaption className="small fw-semibold mb-2">↑ Nord</figcaption>
            <img className="d-block w-100" src={plan.toDataURL()} alt="Plan avec les cloisons, les surfaces, les cotes et le débattement des portes" />
            <div className="pt-3 small" style={{ width: `${paperMm(100)}mm` }}>
              <div className="plan-scale" aria-hidden="true" />
              <div className="d-flex justify-content-between pt-1"><span>0</span><span>1 m</span></div>
            </div>
          </figure>
          <div className="plan-tables flex-grow-1">
            <h2 className="h5">Surfaces intérieures</h2>
            <table className="table table-sm mb-4">
              <tbody>
                {APARTMENT_ROOMS.map(room => (
                  <tr key={room.name}>
                    <th scope="row" className="fw-normal">{room.name}</th>
                    <td className="text-end text-nowrap">{areaLabel(room.areaM2)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="fw-bold">
                <tr>
                  <th scope="row">Total</th>
                  <td className="text-end text-nowrap">{areaLabel(APARTMENT_AREA_M2)}</td>
                </tr>
              </tfoot>
            </table>
            <h2 className="h5">Ouvertures</h2>
            <table className="table table-sm mb-2">
              <tbody>
                {APARTMENT_OPENINGS.map(({ name, widthCm, heightCm }) => (
                  <tr key={name}>
                    <th scope="row" className="fw-normal">{name}</th>
                    <td className="text-end text-nowrap">
                      {formatCm(widthCm)}{heightCm && ` × ${formatCm(heightCm)}`} cm
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="small text-body-secondary">Portes mesurées entre feuillures, hors vantaux. Baie vitrée mesurée hors tout du dormant.</p>
            <h2 className="h5 mt-4">Angles de débattement</h2>
            <table className="table table-sm mb-2">
              <tbody>
                {DOOR_SWINGS.map(({ label, startAngle, endAngle }) => (
                  <tr key={label}>
                    <th scope="row" className="fw-normal">{label}</th>
                    <td className="text-end text-nowrap">{formatAngle.format(Math.abs(endAngle - startAngle) * 180 / Math.PI)}°</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="small text-body-secondary">Surfaces entre les faces intérieures des murs, hors seuils et volumes fermés.</p>
          </div>
        </div>
        <footer className="border-top mt-4 pt-3 small d-flex flex-wrap justify-content-between gap-2">
          <ul className="d-flex flex-wrap list-unstyled gap-3 mb-0">
            <li><span className="legend-line" style={{ borderColor: CONCRETE_TRACE_COLOR }} />Béton</li>
            <li><span className="legend-line" style={{ borderColor: PLASTER_COLOR }} />Placo</li>
            <li><span className="legend-line legend-dash" style={{ borderColor: OPENING_COLOR }} />Seuil</li>
            <li><span className="legend-line legend-dash" style={{ borderColor: DOOR_SWING_COLOR }} />Débattement</li>
          </ul>
          <p className="mb-0">Format A4 · Imprimer à 100 % (taille réelle)</p>
        </footer>
      </main>
    </>
  );
}

createRoot(document.getElementById('root')!).render(<ApartmentPlanPrint />);
