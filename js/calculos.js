/* Parámetros simplificados para el simulador; no sustituyen un cálculo fiscal real. */
function obtenerFormaJuridica(valor) {
  return FORMAS_JURIDICAS.find(function (forma) { return forma.v === valor; }) || FORMAS_JURIDICAS[FORMAS_JURIDICAS.length - 1];
}

/* Las aportaciones son financiación propia disponible, no un gasto de apertura. */
function calcularFinanciacionJuridica(forma, propio, socios, prestamo, inversion, minimoCooperativa, capitalDeclarado) {
  function importe(valor) { valor=Number(valor); return Number.isFinite(valor) && valor>0 ? valor : 0; }
  propio=importe(propio); socios=importe(socios); prestamo=importe(prestamo); inversion=importe(inversion);
  var minimo=0, suscrito=0, pendiente=0, faltaDato=false;
  if(forma==='sl' || forma==='sa'){
    var legal=forma==='sl'?1:60000;
    suscrito=capitalDeclarado==null?legal:importe(capitalDeclarado);
    faltaDato=suscrito<legal;
    minimo=forma==='sa'?Math.round(suscrito*25)/100:suscrito;
    pendiente=forma==='sa'?suscrito-minimo:0;
  }
  else if(forma==='cooperativa'){
    faltaDato=minimoCooperativa===null || minimoCooperativa===undefined || String(minimoCooperativa).trim()==='';
    minimo=importe(minimoCooperativa); faltaDato=faltaDato || minimo<=0; suscrito=minimo;
  }
  var aportado=propio+socios;
  if(forma==='sa') pendiente=Math.max(0,suscrito-Math.min(suscrito,aportado));
  return {minimo:minimo,suscrito:suscrito,pendiente:pendiente,faltaDato:faltaDato,
    aportado:aportado,recursos:aportado+prestamo,liquidez:aportado+prestamo-inversion,
    faltaCapital:Math.max(0,minimo-aportado), faltaInversion:Math.max(0,inversion-aportado-prestamo)};
}

// Reserva legal de una SL con capital inferior a 3.000 €, sin salida de caja.
function calcularReservaSL(forma,capital,beneficioNeto,reservaPrevia){
  capital=Number(capital)||0; reservaPrevia=Math.max(0,Number(reservaPrevia)||0);
  if(forma!=='sl' || capital<=0 || capital>=3000 || beneficioNeto<=0) return 0;
  return Math.round(Math.min(beneficioNeto*0.20,Math.max(0,3000-capital-reservaPrevia))*100)/100;
}

// La cuota incluye devolución de principal: solo los intereses son gasto financiero.
function calcularPrincipalDevuelto(importe,interesAnual,plazo,meses){
  var saldo=Math.max(0,Number(importe)||0), tasa=Math.max(0,Number(interesAnual)||0)/1200;
  plazo=Math.max(0,Math.floor(Number(plazo)||0)); meses=Math.min(plazo,Math.max(0,Math.floor(Number(meses)||0)));
  if(!saldo || !plazo || !meses) return 0;
  var cuota=tasa ? saldo*tasa/(1-Math.pow(1+tasa,-plazo)) : saldo/plazo;
  var amortizado=0;
  for(var i=0;i<meses;i++){var principal=Math.min(saldo,Math.max(0,cuota-saldo*tasa));saldo-=principal;amortizado+=principal;}
  return Math.round(amortizado*100)/100;
}

// Presupuesto mensual con pagas extraordinarias prorrateadas.
var TIPO_SS_EMPRESA_ESTIMADO = 0.3065;
function calcularPersonal(trabajadores, brutoMensual, salarioPropio, cuotaPropia) {
  function euros(n) { return Math.round((Math.max(0, Number(n) || 0) + Number.EPSILON) * 100) / 100; }
  var wages = euros(Math.floor(Math.max(0, Number(trabajadores) || 0)) * euros(brutoMensual));
  return {wages:wages, ssEmployees:euros(wages * TIPO_SS_EMPRESA_ESTIMADO),
    ownSalary:euros(salarioPropio), ss:euros(cuotaPropia)};
}
function personalDePartida() {
  var cuota = G.ssCostEstablecido ? G.ssCost : (G.ssCost || obtenerFormaJuridica(G.legalForm).ss);
  return calcularPersonal(G.workAlone ? 0 : G.numWorkers, G.workerSalary, G.ownSalary, cuota);
}

function calcularEquilibrioCaja(fijos, variables, ventas, precio) {
  if (!(ventas > 0 && precio > 0 && fijos >= 0 && variables >= 0)) return null;
  // Trabajar en céntimos sobre el mes completo evita redondear el margen unitario.
  var costes = Math.round(fijos * 100);
  var ingresos = Math.round(precio * 100) * ventas;
  var contribucion = ingresos - Math.round(variables * 100);
  var cruce = contribucion > 0 ? costes * ventas / contribucion : null;
  var unidades = cruce === null ? null : Math.ceil(cruce);
  return {
    variableUnitario: variables / ventas,
    margen: contribucion / ventas / 100,
    porcentaje: 100 * contribucion / ingresos,
    cruce: cruce,
    unidades: unidades,
    facturacion: unidades === null ? null : unidades * precio,
    seguridad: cruce === null ? null : 100 * (ventas - cruce) / ventas
  };
}

// Distribuir cada cuota anual en céntimos acumulados evita perder redondeos.
function amortizacionDoceMeses(cuadro) {
  var meses=Array(12).fill(0);
  cuadro.cuentas.forEach(function(bien){
    var primerTramo=13-Number(bien.fechaAdquisicion.slice(5,7));
    meses.forEach(function(_,i){
      var inicial=i<primerTramo;
      var plazo=inicial ? primerTramo : 12;
      var mes=inicial ? i : i-primerTramo;
      var centimos=Math.round(bien.cuotas[inicial ? 0 : 1]*100);
      meses[i]+=Math.round(centimos*(mes+1)/plazo)-Math.round(centimos*mes/plazo);
    });
  });
  return meses.map(function(valor){return valor/100;});
}

function presupuestoEconomico(){
  var cuotas=amortizacionDoceMeses(radixCuadroActual());
  var total=radixRedondearEuros(cuotas.reduce(function(a,b){return a+b;},0));
  var fijos=G.fixedCosts || {};
  var retirada=radixRegimenAmortizacion()==='irpf' ? fijos.ownSalary || 0 : 0;
  var anterior=0;
  var principal=cuotas.map(function(_,indice){
    var acumulado=fijos.loan ? calcularPrincipalDevuelto(G.loanAmount,G.loanInterest,G.loanMonths,indice+1) : 0;
    var importe=radixRedondearEuros(acumulado-anterior);
    anterior=acumulado;
    return importe;
  });
  var gastoFijo=(G.totalFixed||0)-retirada+(total-anterior)/12;
  return {cuotas:cuotas,total:total,principal:principal,retirada:retirada,fijo:Math.max(0,gastoFijo)};
}
