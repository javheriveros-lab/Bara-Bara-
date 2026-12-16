import type { ActivityFocus } from '@/lib/hero-activity';

/**
 * Diapositivas del carrusel principal. Módulo sin 'use client' para que la portada (servidor)
 * lea `focus` y pida a la API la actividad real de cada una.
 *
 * Cada diapositiva tiene un retrato distinto con la misma dirección de arte (web/public/hero):
 * visor neón, luz cálida lateral y contraluz magenta/violeta sobre fondo azul noche.
 * Para agregar una diapositiva: exporta su retrato en 360 y 720 px de ancho (3:4) y súmala aquí.
 */
export type HeroSlide = {
  title: string;
  text: string;
  cta: { label: string; href: string };
  portrait: { src: string; alt: string };
  /** Tipos que se muestran primero en "Actividad en tu colonia". */
  focus: ActivityFocus;
  tone: 'violet' | 'magenta' | 'indigo';
};

export const HERO_SLIDES: readonly HeroSlide[] = [
  {
    title: 'Compra, renta e intercambia con tu comunidad',
    text: 'Todo cerca de ti, sin especulación ni comisiones abusivas.',
    cta: { label: 'Explorar', href: '/buscar' },
    portrait: { src: 'vecina-visor-verde', alt: 'Vecina con visor holográfico verde y sudadera amarilla' },
    focus: ['RENT', 'BARTER', 'SALE', 'SERVICE'],
    tone: 'violet',
  },
  {
    title: 'Intercambia sin dinero',
    text: 'El intercambio no paga comisión. Di qué ofreces y qué buscas.',
    cta: { label: 'Ver intercambios', href: '/buscar?tipo=intercambio' },
    portrait: { src: 'vecino-mezclilla', alt: 'Vecino con visor holográfico y chamarra de mezclilla' },
    focus: ['BARTER', 'RENT'],
    tone: 'magenta',
  },
  {
    title: 'Publica gratis, vende o ofrece tu oficio',
    text: 'Solo pagas 5% cuando cierras un trato de venta, renta o servicio.',
    cta: { label: 'Publicar', href: '/publicar' },
    portrait: { src: 'vecino-plomero', alt: 'Plomero con visor holográfico verde y llave stillson al hombro' },
    focus: ['SALE', 'SERVICE'],
    tone: 'indigo',
  },
];
