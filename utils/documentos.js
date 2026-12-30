// Números de factura:
//   fiscal             "000-001-01-00000123"  establecimiento, punto de emisión, tipo y correlativo (Fase B1)
//   fiscal (anterior)  "CAI-00000123"         facturas emitidas antes de la Fase B1
//   interno            "INT-000123"
const DIECISEIS = /^\d{3}-\d{3}-\d{2}-\d{8}$/;

function partirNumero(numeroFactura) {
  const i = numeroFactura.lastIndexOf('-');
  return {
    prefijo: i === -1 ? '' : numeroFactura.slice(0, i),
    correlativo: i === -1 ? numeroFactura : numeroFactura.slice(i + 1),
    dieciseis: DIECISEIS.test(numeroFactura),
  };
}

// Lo que se muestra en pantalla. El de 16 dígitos va completo: su correlativo se repite en cada punto de
// emisión. Del formato anterior, solo el correlativo: el CAI va aparte.
function numeroCorto(numeroFactura, tipo) {
  const partes = partirNumero(numeroFactura);
  return tipo === 'fiscal' && !partes.dieciseis ? partes.correlativo : numeroFactura;
}

module.exports = { partirNumero, numeroCorto };
