// Escenarios de la demo (clientes y mensajes FICTICIOS).
// rapido: true = el cliente manda el mensaje pegado al anterior (para mostrar la agrupación de mensajes).
export const ESCENARIOS = {
  laura: {
    datos: { nombre: 'Laura Rincón', telefono: '+57 300 ••• 4411', origen: 'Anuncio Meta · "iPhone 17 Pro Max a cuotas"', ctwa_clid: 'ARAkLkA8rmlFeiCktEJQ-QTwRiyYHAFDLMNDBH0CD3qpjd0HR4irJ6LEkR7JwFF4XvnO2E4Nx0-hM' },
    msgs: ['Hola, vi el anuncio del iPhone 17 Pro Max', 'Nuevo', 'A cuotas con Addi', 'Ya me aprobaron con Addi, paso hoy por Cabecera'],
  },
  andres: {
    datos: { nombre: 'Andrés Pinzón', telefono: '+57 315 ••• 2290', origen: 'Orgánico (sin anuncio)' },
    msgs: [{ t: 'Buenas', rapido: false }, { t: 'quiero el iPhone 16 y dar mi 13 como parte de pago', rapido: true }, '85%, me queda mejor Cuarta Etapa'],
  },
  julian: {
    datos: { nombre: 'Julián Arenas', telefono: '+57 301 ••• 7765', origen: 'Anuncio Meta · "iPhone 15 desde $2,7 M"', ctwa_clid: 'ARAkLkB2demo-julian-clid' },
    msgs: ['hola cuánto vale el iPhone 15', 'de contado', 'uy, lo pienso y te aviso'],
  },
  camila: {
    datos: { nombre: 'Camila Duarte', telefono: '+57 317 ••• 1038', origen: 'Instagram · perfil' },
    msgs: ['hola', 'busco un iPhone 16', 'nuevo', '256', 'de contado', 'no', 'Cabecera'],
  },
  gerente: {
    datos: { nombre: 'Mario Quintero', telefono: '+57 310 ••• 5521', origen: 'Orgánico (sin anuncio)', sede: 'Cuarta Etapa' },
    msgs: ['Buenas tardes, necesito hablar con el gerente, tengo un reclamo por una garantía'],
  },
};

export const NOMBRES_LIBRES = ['Valentina Ortiz', 'Sebastián Mora', 'Daniela Prada', 'Felipe Rueda', 'Natalia Castro'];
