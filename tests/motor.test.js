import test from 'node:test';
import assert from 'node:assert/strict';
import { clasificar, nuevaConversacion, turno, ficha, eventoCompra } from '../shared/motor.js';

const charla = (msgs, datos) => {
  let s = nuevaConversacion(datos); const out = [];
  for (const m of msgs) { const r = turno(s, m); s = r.estado; out.push(r.respuesta); }
  return { s, out };
};

test('clasifica producto sin confundir el equipo de retoma', () => {
  const c = clasificar('Quiero el iPhone 17 Pro Max y dar mi iPhone 13 como parte de pago');
  assert.equal(c.producto, 'iPhone 17 Pro Max');
  assert.equal(c.retoma, true);
  assert.equal(c.retomaModelo, 'iPhone 13');
});

test('crédito aprobado pasa directo a la asesora', () => {
  const { s, out } = charla(['Hola, me aprobaron el crédito con Addi para el iPhone 16'], { nombre: 'Laura Gómez' });
  assert.equal(s.fase, 'TRASPASO');
  assert.equal(s.temperatura, 'Caliente');
  assert.match(s.motivoTraspaso, /Crédito aprobado \(Addi\)/);
  assert.match(out[0], /Laura/);
});

test('pregunta a pregunta: una sola pregunta por turno hasta la compra', () => {
  const { s, out } = charla(['Hola', '¿tienen el iPhone 16?', 'nuevo', '128', 'de contado', 'no', 'cabecera'], { nombre: 'Julián' });
  for (const r of out.slice(0, -1)) assert.equal((r.match(/\?/g) || []).length, 1, r);
  assert.equal(s.fase, 'TRASPASO');
  assert.equal(s.asesora, 'Sofía');
  assert.equal(s.etapa, 'Compra');
});

test('retoma: recoge modelo y batería y luego deriva', () => {
  const { s } = charla(['Quiero el iPhone 17 y dar mi iPhone 13 como parte de pago', 'tiene 86%'], { nombre: 'Andrés' });
  assert.equal(s.fase, 'TRASPASO');
  assert.equal(s.motivoTraspaso, 'Avalúo de retoma');
  assert.equal(s.d.retoma.bateria, '86%');
});

test('lo pienso deja al cliente tibio con seguimiento', () => {
  const { s } = charla(['iPhone 16', 'nuevo', '128', 'lo pienso y te aviso']);
  assert.equal(s.fase, 'BOT');
  assert.equal(s.temperatura, 'Tibio');
});

test('en fase de asesora el bot no responde', () => {
  let s = charla(['me aprobaron con sistecredito']).s;
  const r = turno(s, '¿hola?');
  assert.equal(r.respuesta, null);
});

test('pedir gerencia escala', () => {
  const { s } = charla(['quiero hablar con el gerente']);
  assert.equal(s.motivoTraspaso, 'Pidió hablar con gerencia');
});

test('ficha y evento de compra', () => {
  const { s } = charla(['me aprobaron con Addi para el iPhone 16'], { nombre: 'Laura', ctwa_clid: 'ARAk123' });
  assert.match(ficha(s).texto, /APROBADO/);
  const e = eventoCompra(s, 3100000, 1);
  assert.equal(e.data[0].event_name, 'Purchase');
  assert.equal(e.data[0].user_data.ctwa_clid, 'ARAk123');
});

test('retoma: "Sí, mi iPhone 13" y responder el modelo no cambia el equipo que busca', () => {
  let s = nuevaConversacion({ nombre: 'Pedro', sede: 'Cabecera' });
  for (const m of ['quiero el iphone 16', 'nuevo', '128', 'de contado']) s = turno(s, m).estado;
  assert.equal(s.pregunta, 'retoma');
  let r = turno(s, 'Sí, mi iPhone 13');
  assert.equal(r.estado.d.retoma.modelo, 'iPhone 13');
  assert.equal(r.estado.d.producto, 'iPhone 16');
  let s2 = nuevaConversacion({ nombre: 'Pedro' });
  for (const m of ['quiero el iphone 16', 'nuevo', '128', 'de contado', 'si']) s2 = turno(s2, m).estado;
  assert.equal(s2.pregunta, 'retomaModelo');
  s2 = turno(s2, 'iPhone 14').estado;
  assert.equal(s2.d.retoma.modelo, 'iPhone 14');
  assert.equal(s2.d.producto, 'iPhone 16');
});
