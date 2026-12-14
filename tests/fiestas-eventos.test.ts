import { test } from "node:test";
import assert from "node:assert/strict";
import { eventOf, type MinorContract } from "../src/fiestas";

const c = (titulo: string, fecha: string | null = "2026-12-12"): MinorContract => ({ id: "x", expediente: null, titulo, unidad: null, adjudicatario: null, importe: null, fecha, url: "" });
const MERCADO = "Mercado Medieval y Navideño";

test("el Mercado Medieval y Navideño: por su nombre, cualquier día", () => {
  assert.equal(eventOf(c("Prestación del servicio de controladores de acceso durante la celebración de la actividad XIX Mercado Medieval y Navideño de Gines 2026", "2026-11-30")), MERCADO);
  assert.equal(eventOf(c("Servicio de veterinario autorizado y federado para los eventos MERCADO MEDIVAL Y NAVIDEÑO 2025", "2025-09-23")), MERCADO);
  assert.equal(eventOf(c("ILUMINACIÓN PARA EL MERCADILLO NAVIDEÑO 2025", "2025-11-19")), MERCADO);
  assert.equal(eventOf(c("Servicios para la sonorización del Mercadillo de Navidad")), MERCADO);
  assert.notEqual(eventOf(c("Contratación de un servicio de transporte para la excursión cultural de \"Mercadillos Navideños\"", "2024-09-12")), MERCADO);
});

test("el Mercado Medieval y Navideño: sus actuaciones, por la fecha", () => {
  for (const t of [
    "Contrato menor de servicios artísticos de animación itinerante y espectáculos de fuego.Alan",
    "Contrato menor de servicios artísticos de espectáculo de acrobacias Estela",
    "Servicios artísticos del grupo MALATICH con malabares y equilibrismo",
    "Contrato menor de servicio del grupo Galeot con música celtica",
    "Contrato menor de servicios artísticos de Ramalleira",
    "Contrato menor de servicios grupos musicales Raebellion y Tundrak",
    "Contrato menos de servicio exposición taller de herrería medieval",
    "Contrato menos de servicio exposición taller de cantería medieval",
    "El objeto del contrato consiste en el suministro, en régimen de alquiler, del mobiliario y elementos auxiliares incluyendo sillas, mesas y manteles, necesarios…",
    "Contrato menor de servicios artísticos del grupo ARTIMAÑA"
  ]) assert.equal(eventOf(c(t)), MERCADO, t);
  // Same kind of service on other days, or other things those days.
  assert.equal(eventOf(c("Contrato menor de servicios artísticos de Ramalleira", "2026-06-12")), null);
  assert.notEqual(eventOf(c("Actuación del grupo \"La Trupe\" en el día de celebración de la Constitución Española", "2025-12-10")), MERCADO);
  assert.equal(eventOf(c("Pasacalles de soldaditos y soldaditas de plomo para acompañar al Trineo de la alegría", "2024-12-11")), null);
  assert.equal(eventOf(c("El objeto del presente contrato menor de obras consiste en la detección del origen y la localización de humedades")), null);
  assert.equal(eventOf(c("Contrato menor de servicio de ambulancia para el día de la cabalgata de Reyes Magos 2025", "2025-01-07")), "Navidad y Reyes");
});

test("El Rocío, aparte de La Pará", () => {
  for (const t of [
    "Suministro de un vehículo para la romería del Rocío",
    "SUMINISTRO DE VALLAS PARA LA ROMERÍA DEL ROCIO 2025",
    "Suministro de un vehículo en régimen de alquiler para el equipo de comunicaciones para su movilidad en los días del camino del Rocío 2025",
    "CONTRATO MENOR SERVICIO DE AMBULANCIA EN LA MISA DE ROMEROS"
  ]) assert.equal(eventOf(c(t, "2025-06-12")), "El Rocío", t);
  assert.equal(eventOf(c("El presente contrato tiene por objeto la contratación del grupo POR SEVILLANAS, con motivo la la celebración de la noche Rociera que se celebrará en la Pará 2026", "2026-09-25")), "La Pará");
  assert.equal(eventOf(c("Organización y asistencia técnica del Concurso internacional de Enganches de Tradición de \"Una Pará en Gines 2025\"", "2025-10-02")), "La Pará");
  for (const t of [
    "Demolición del edificio sito en la Calle Ntra. Sra. del Rocío nº 5",
    "CONTRATO MENOR DE SUMINISTRO DE PRODUCTOS, MATERIALES Y ACCESORIOS DE PINTURA (DROGUERIA VIRGEN DEL ROCIO)",
    "Desplazamiento de 55 personas a la actividad de peregrinación al Camino de Santiago"
  ]) assert.equal(eventOf(c(t, "2026-04-10")), null, t);
});
