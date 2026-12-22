const filasTesoreria = [
  ['inicio','Saldo inicial'], ['ventas','Ventas y servicios'], ['otros','Otros cobros'],
  ['cobros','Total cobros'], ['alquiler','Alquiler'], ['wages','Salario empleados'],
  ['ssEmployees','SS empleados'], ['ownSalary','Salario emprendedor'], ['ss','SS emprendedor'],
  ['ajustes','Ajustes de personal'], ['compras','Proveedores'], ['suministros','Suministros'],
  ['publicidad','Publicidad'], ['servicios','Servicios y otros pagos'], ['prestamo','Préstamo'],
  ['impuestos','Impuestos'], ['pagos','Total pagos'], ['flujo','Flujo mensual'],
  ['saldo','Saldo final'], ['clientes','Pendiente de cobro'], ['proveedores','Pendiente de pago']
];
const totalesTesoreria = ['inicio','cobros','pagos','flujo','saldo'];

function previsionesTesoreria(){
  const f=G.fixedCosts, v=G.variableCosts;
  return RADIX_FACTORES_PREVISION.map(function(factor,i){
    const detalle=createEmptyPnL();
    detalle.ingresos_operativos=Math.round(G.monthlySales*factor)*G.avgPrice;
    detalle.compras=(v.supplies||0)*factor;
    detalle.suministros=(v.utilities||0)*factor;
    detalle.servicios=(f.telecom||0)+((v.transport||0)+(v.commissions||0)+(v.misc||0))*factor;
    detalle.costos_financieros=G.loanMonths && i>=G.loanMonths ? 0 : f.loan||0;
    return detalle;
  });
}

// El desfase se aplica después de consumir el inventario pagado en la apertura.
function planTesoreria(historial, impuesto){
  const red=radixRedondearEuros;
  const apertura=G.expenses||{};
  const datos=historial ? historial.map(m=>m.detalle) : previsionesTesoreria();
  const plazoCobro=G.plazoCobro||0, plazoPago=G.plazoPago||0;
  let saldo=red(G.saldoApertura ?? G.capital);
  let stock=apertura.inventory||0, clientes=0, proveedores=0, base=0;
  const ventas=[], compras=[];
  const fiscal=presupuestoEconomico();
  const meses=datos.map(function(d,i){
    const personal=d.personalBase || {};
    const pagosPersonal=PARTIDAS_PERSONAL.reduce((s,p)=>s+(personal[p[1]]||0),0);
    const consumo=Math.min(stock,red(d.compras));
    stock=red(stock-consumo);
    ventas.push(red(d.ingresos_operativos));
    compras.push(red(d.compras-consumo));
    const mes={
      inicio:saldo, ventas:ventas[i-plazoCobro]||0, otros:red(d.ingresos_financieros+d.subvenciones),
      alquiler:red(Math.max(0,d.alquiler-(i===0?apertura.rent||0:0))),
      ...personal, ajustes:red(d.personal-pagosPersonal), compras:compras[i-plazoPago]||0,
      suministros:red(d.suministros), publicidad:red(d.publicidad),
      servicios:red(d.servicios+d.seguros+d.asesoria+d.otros_gastos),
      prestamo:red(d.costos_financieros), impuestos:red(d.impuestos)
    };
    clientes=red(clientes+ventas[i]-mes.ventas);
    proveedores=red(proveedores+compras[i]-mes.compras);
    mes.clientes=clientes;
    mes.proveedores=proveedores;
    const devengo=calcPnLTotals(d);
    base+=devengo.ingresos-devengo.gastos+fiscal.principal[i]+fiscal.retirada-fiscal.cuotas[i];
    if(i===11){
      const estimado=red(Math.max(0,red(base))*obtenerFormaJuridica(G.legalForm).tipo);
      mes.impuestos=red(mes.impuestos+(impuesto ?? estimado));
    }
    mes.cobros=red(mes.ventas+mes.otros);
    mes.pagos=red(mes.alquiler+red(d.personal)+mes.compras+mes.suministros+mes.publicidad+mes.servicios+mes.prestamo+mes.impuestos);
    mes.flujo=red(mes.cobros-mes.pagos);
    saldo=mes.saldo=red(saldo+mes.flujo);
    return mes;
  });
  return meses;
}

function plazosTesoreria(){
  function selector(id,texto){
    const opciones=[0,1,2,3].map(n=>'<option value="'+n+'"'+(G[id]===n?' selected':'')+'>'+(n?n*30+' días':'Al contado')+'</option>');
    return '<div class="fg"><label for="'+id+'">'+texto+'</label><select id="'+id+'" data-radix-input="actualizarPlazos">'+opciones.join('')+'</select></div>';
  }
  return '<section class="cd"><div class="ci cig">💰</div><h2>Plan de tesorería mensual</h2><div class="tes-plazos">'+
    selector('plazoCobro','¿Cuándo cobras a tus clientes?')+selector('plazoPago','¿Cuándo pagas a proveedores?')+
    '</div><div id="tes-prevision"></div></section>';
}

function actualizarPlazos(){
  G.plazoCobro=Number(el('plazoCobro').value);
  G.plazoPago=Number(el('plazoPago').value);
  el('tes-prevision').innerHTML=contenidoTesoreria(planTesoreria(),false,true);
  dibujarTesoreria();
}

function tesoreriaActual(){
  return G.pnlHistory?.length===12 ? planTesoreria(G.pnlHistory,G.impuestoCierre) : planTesoreria();
}

function contenidoTesoreria(meses,real,detalle){
  const fin=meses[11];
  const saldos=[meses[0].inicio,...meses.map(m=>m.saldo)];
  const minimo=Math.min(...saldos);
  const primerNegativo=saldos.findIndex(n=>n<0);
  const negativos=meses.filter(m=>m.saldo<0).length;
  const momento=i=>i?'mes '+i:'apertura';
  const ajustada=minimo<meses.reduce((s,m)=>s+m.pagos,0)/12;
  const aviso=minimo<0 ? 'Primer déficit en '+momento(primerNegativo)+'. Financiación adicional necesaria: '+fmt(-minimo)+' €.' :
    ajustada?'Tesorería ajustada. El mínimo cubre menos de un mes medio de pagos.':'La tesorería cubre todos los pagos previstos.';
  const cifras=[['Saldo inicial',fmt(saldos[0])+' €'],['Saldo final',fmt(fin.saldo)+' €'],['Mínimo · '+momento(saldos.indexOf(minimo)),fmt(minimo)+' €'],['Meses en negativo',negativos]];
  const tabla='<div class="tw tes-tabla"><table><thead><tr><th>Concepto (€)</th>'+meses.map((m,i)=>'<th>Mes '+(i+1)+'</th>').join('')+'</tr></thead><tbody>'+
    filasTesoreria.map(([key,label])=>'<tr class="'+(totalesTesoreria.includes(key)?'tr-t':'')+'"><th>'+label+'</th>'+
      meses.map(m=>'<td class="'+(m[key]<0?'tes-rojo':'')+'">'+fmt(m[key]||0)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
  const comparacion=real?' · Desviación final frente a la previsión: '+fmt(fin.saldo-planTesoreria()[11].saldo)+' €':'';
  return '<p>'+(real?'Cierre de la simulación':'Previsión')+' · Cobro a '+30*(G.plazoCobro||0)+' días · Pago a '+30*(G.plazoPago||0)+' días'+comparacion+'</p>'+
    '<div class="tes-cifras">'+cifras.map(([label,value])=>'<div>'+label+'<br><strong>'+value+'</strong></div>').join('')+'</div>'+
    '<p class="al al-'+(minimo<0?'d':ajustada?'w':'s')+'">'+aviso+'</p>'+
    '<canvas class="tes-grafico" width="1200" height="270" role="img" aria-label="Saldo de apertura y al cierre de cada mes"></canvas>'+
    '<p>Pendiente al cierre · Cobros '+fmt(fin.clientes)+' € · Pagos '+fmt(fin.proveedores)+' €</p>'+
    (detalle?tabla+'<p>30 días equivalen a un mes. Se descuentan el alquiler y las existencias ya pagados. Impuesto estimado al cierre del mes 12. La fianza permanece depositada.</p>':'')+
    '<div class="bc no-print"><button class="btn bs" data-radix-click="pdfTesoreria">Guardar tesorería en PDF</button><button class="btn bs" data-radix-click="excelTesoreria">Descargar Excel</button>'+
    (!real && G.turn===9?'<button class="btn bs" data-radix-click="revisarFinanciacion">Revisar financiación</button>':'')+'</div><p class="no-print tes-estado" role="status"></p>';
}

function dibujarTesoreria(root=area(),meses=tesoreriaActual()){
  const canvas=root.querySelector('.tes-grafico');
  if(!canvas)return;
  const ctx=canvas.getContext('2d');
  const valores=[meses[0].inicio,...meses.map(m=>m.saldo)];
  const bajo=Math.min(0,...valores), alto=Math.max(0,...valores) || (bajo===0?1:0);
  const x=i=>180+81*i, y=n=>212-175*(n-bajo)/(alto-bajo||1);
  ctx.clearRect(0,0,1200,270);
  ctx.font='22px Arial';
  ctx.fillStyle='#41454b';
  ctx.textAlign='right';
  for(let i=0;i<=4;i++){
    const n=bajo+(alto-bajo)*i/4;
    ctx.fillText(fmt(n)+' €',155,y(n)+6,150);
    ctx.fillRect(174,y(n),985,1);
  }
  ctx.fillStyle='#ba433b';
  ctx.fillRect(174,y(0),985,3);
  ctx.textAlign='center';
  ctx.strokeStyle='#087957';
  ctx.lineWidth=5;
  ctx.beginPath();
  valores.forEach((v,i)=>{
    ctx.lineTo(x(i),y(v));
    ctx.fillStyle=v<0?'#ba433b':'#087957';
    ctx.fillRect(x(i)-6,y(v)-6,12,12);
    ctx.fillText(i?'M'+i:'Inicio',x(i),251);
  });
  ctx.stroke();
}

async function pdfTesoreria(automatico=false){
  const estado=area().querySelector('.tes-estado');
  if(estado)estado.textContent='Generando PDF de tesorería…';
  try{
    const resultado=await guardarPDFEnDrive('tesoreria','05_Plan_de_Tesoreria.pdf','landscape',!automatico);
    if(estado)estado.textContent=automatico ? (resultado.drive==='sin-confirmacion'?'PDF enviado a Drive sin confirmación de guardado.':'Revisa el envío a Drive.') : radixMensajePDF(resultado);
    if(automatico && resultado.drive==='sin-confirmacion'){
      G.tesoreriaEnviada=true;
      radixAutoGuardarAhora();
    }
  }catch(error){
    if(estado)estado.textContent='No se pudo generar el PDF. Vuelve a intentarlo.';
    console.warn(error);
  }
}

async function crearLibroTesoreria(){
  const meses=tesoreriaActual();
  const libro=new ExcelJS.Workbook();
  const hoja=libro.addWorksheet('Tesorería',{
    views:[{state:'frozen',xSplit:1,ySplit:1}],
    pageSetup:{orientation:'landscape',paperSize:8,fitToPage:true,fitToWidth:1,fitToHeight:1}
  });
  hoja.getColumn(1).width=30;
  const formato='#,##0.00;[Red](#,##0.00);0.00';
  function destacar(celda,titulo){
    celda.font={bold:true,color:{argb:titulo?'FFFFFFFF':'FF263C48'}};
    celda.fill={type:'pattern',pattern:'solid',fgColor:{argb:titulo?'FF263C48':'FFDDF1EA'}};
  }
  const encabezado=hoja.addRow(['Tesorería (€)',...meses.map((_,i)=>'Mes '+(i+1))]);
  encabezado.height=21;
  encabezado.eachCell(celda=>destacar(celda,true));

  // Referencias por concepto para conservar las fórmulas si se añaden partidas.
  const filas={};
  for(const [clave,etiqueta] of filasTesoreria){
    const fila=hoja.addRow([etiqueta,...meses.map(m=>m[clave]??0)]);
    filas[clave]=fila.number;
    fila.height=17;
    fila.eachCell((celda,columna)=>{
      if(columna>1)celda.numFmt=formato;
      if(totalesTesoreria.includes(clave))destacar(celda,false);
    });
  }
  meses.forEach((mes,i)=>{
    const columna=hoja.getColumn(i+2);
    columna.width=17;
    const ref=clave=>hoja.getCell(filas[clave],i+2).address;
    function formula(clave,expresion){
      hoja.getCell(ref(clave)).value={formula:expresion,result:mes[clave]};
    }
    if(i>0)formula('inicio',hoja.getCell(filas.saldo,i+1).address);
    formula('cobros','SUM('+ref('ventas')+':'+ref('otros')+')');
    formula('pagos','SUM('+ref('alquiler')+':'+ref('impuestos')+')');
    formula('flujo',ref('cobros')+'-'+ref('pagos'));
    formula('saldo',ref('inicio')+'+'+ref('flujo'));
  });
  const pie=hoja.addRow([G.bizName||'Negocio',G.pnlHistory?.length===12?'Cierre':'Previsión',
    'Cobro (días)',(G.plazoCobro||0)*30,'Pago (días)',(G.plazoPago||0)*30]);
  pie.eachCell(celda=>{if(typeof celda.value==='string')destacar(celda,true);});
  return libro.xlsx.writeBuffer();
}

async function excelTesoreria(){
  const estado=area().querySelector('.tes-estado');
  try{
    if(!window.ExcelJS)throw new Error('ExcelJS no disponible');
    const contenido=await crearLibroTesoreria();
    const enlace=document.createElement('a');
    enlace.href=URL.createObjectURL(new Blob([contenido],{
      type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    }));
    enlace.download='05_Plan_de_Tesoreria.xlsx';
    document.body.appendChild(enlace);
    enlace.click();
    enlace.remove();
    setTimeout(()=>URL.revokeObjectURL(enlace.href),1000);
  }catch(error){
    if(estado)estado.textContent='No se pudo crear el Excel. Comprueba la conexión y vuelve a cargar la página.';
    console.warn(error);
  }
}
