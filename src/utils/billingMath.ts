/**
 * Redondea un número a 2 decimales replicando REDONDEAR(x; 2) de Excel.
 */
export function redondear2Decimales(valor: number): number {
  if (!Number.isFinite(valor)) return 0;
  return Math.round((valor + (valor >= 0 ? 1e-9 : -1e-9)) * 100) / 100;
}

/**
 * Replica exactamente la fórmula de Excel:
 * =MULTIPLO.SUPERIOR(REDONDEAR(I2-J2;2);50)
 *
 * Usa aritmética entera en centavos para evitar imprecisiones de punto flotante.
 */
export function calcularMultiploSuperior50(valor: number): number {
  const redondeado = redondear2Decimales(valor);
  if (redondeado <= 0) return 0;
  const centavos = Math.round(redondeado * 100);
  return Math.ceil(centavos / 5000) * 50;
}
