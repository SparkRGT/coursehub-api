/**
 * Prueba de carga básica y controlada. No certifica capacidad: registra una
 * hipótesis, un entorno y unas métricas observables para una ruta concreta.
 *
 *   BASE_URL=http://localhost:4500 ROUTE=/v1/courses CONNECTIONS=10 DURATION=10 \
 *     npm run load:test
 */
import autocannon from 'autocannon';

const baseUrl = (process.env.BASE_URL ?? 'http://localhost:4500').replace(
  /\/$/u,
  '',
);
const route = process.env.ROUTE ?? '/v1/courses';
const connections = Number(process.env.CONNECTIONS ?? 10);
const duration = Number(process.env.DURATION ?? 10);
const authToken = process.env.AUTH_TOKEN;

const scenario = { url: `${baseUrl}${route}`, connections, duration };

console.log(
  `Carga: GET ${scenario.url} · ${connections} conexiones · ${duration}s`,
);

const result = await autocannon({
  url: scenario.url,
  connections,
  duration,
  pipelining: 1,
  headers: authToken ? { authorization: `Bearer ${authToken}` } : {},
});

const summary = {
  escenario: scenario,
  peticiones: {
    total: result.requests.total,
    porSegundo: result.requests.average,
  },
  respuestas: {
    erroresDeRed: result.errors,
    timeouts: result.timeouts,
    no2xx: result.non2xx,
    porEstado: result.statusCodeStats,
  },
  latenciaMs: {
    p50: result.latency.p50,
    p97_5: result.latency.p97_5,
    p99: result.latency.p99,
    maxima: result.latency.max,
  },
  transferenciaKBps: Math.round(result.throughput.average / 1024),
};

console.log(JSON.stringify(summary, null, 2));

// Un error de red o una respuesta fuera de 2xx invalida la medición: la carga
// no se repite con más presión, se investiga el cuello de botella.
if (result.errors > 0 || result.non2xx > 0) process.exitCode = 1;
