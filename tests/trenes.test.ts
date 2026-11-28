import { describe, expect, it } from 'vitest';
import {
  classifyTrenesSeverity,
  parseTrenesBranchHtml,
  parseTrenesModsHtml,
  RAIL_BRANCHES,
} from '../server/adapters/trenes.ts';

describe('Trenes Argentinos adapter parsing and classification', () => {
  it('classifies total interruption as urgente and partial/limited service as precaucion', () => {
    expect(
      classifyTrenesSeverity(
        'Línea Roca: interrupción total del servicio por falla eléctrica'
      )
    ).toBe('urgente');
    expect(
      classifyTrenesSeverity(
        'Línea Roca: servicio limitado entre Constitución y Temperley'
      )
    ).toBe('precaucion');
    expect(
      classifyTrenesSeverity(
        'Línea Mitre: trenes con demoras de 15 minutos por problemas técnicos'
      )
    ).toBe('precaucion');
    expect(
      classifyTrenesSeverity(
        'Línea Mitre: servicio normalizado en todos sus ramales'
      )
    ).toBe('resuelto');
  });

  it('parses valid modificaciones HTML and rejects soft-error HTML pages', () => {
    const validHtml = `
      <html>
        <head><title>Modificaciones en el servicio y novedades | Argentina.gob.ar</title></head>
        <body>
          <main>
            <h1>Trenes Argentinos - Modificaciones en el servicio</h1>
            <details>
              <summary>Línea Roca</summary>
              <div class="alert alert-warning">
                <h5>Servicio limitado ramal Ezeiza</h5>
                <p>El ramal Ezeiza circula con servicio limitado entre Plaza Constitución y Llavallol por obras en zona de vías.</p>
              </div>
            </details>
            <details>
              <summary>Línea Mitre</summary>
              <div class="alert alert-success">
                <p>Servicio normal en todos los ramales.</p>
              </div>
            </details>
          </main>
        </body>
      </html>
    `;
    const okParsed = parseTrenesModsHtml(validHtml);
    expect(okParsed.ok).toBe(true);
    expect(okParsed.matchedLineSections).toBe(2);
    expect(okParsed.items.length).toBeGreaterThan(0);
    expect(okParsed.items[0]?.lineKey).toBe('roca');
    expect(okParsed.items[0]?.severity).toBe('precaucion');

    const errorHtml = `
      <html>
        <head><title>404 - Página no encontrada</title></head>
        <body><h1>Error 404</h1><p>El recurso no existe.</p></body>
      </html>
    `;
    const errParsed = parseTrenesModsHtml(errorHtml);
    expect(errParsed.ok).toBe(false);
  });

  it('extracts alerts and schedules from a specific branch page', () => {
    const branch = RAIL_BRANCHES.find((b) => b.id === 'mitre-retiro-tigre');
    expect(branch).toBeDefined();
    const html = `
      <html>
        <head><title>Línea Mitre - Ramal Tigre | Argentina.gob.ar</title></head>
        <body>
          <main>
            <div class="alert alert-warning">
              Los trenes no se detienen en estación Virreyes por trabajos en andén.
            </div>
            <a href="https://www.argentina.gob.ar/sites/default/files/horarios-tigre.pdf">
              Descargar horarios ramal Tigre
            </a>
          </main>
        </body>
      </html>
    `;
    const res = parseTrenesBranchHtml(html, branch!, '2026-11-23T15:00:00.000Z');
    expect(res.ok).toBe(true);
    expect(res.alerts.length).toBeGreaterThan(0);
    expect(res.horariosUrl).toContain('horarios-tigre.pdf');
  });
});
