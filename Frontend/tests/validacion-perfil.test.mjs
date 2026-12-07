import test from 'node:test';
import assert from 'node:assert/strict';
import { validarNombreCompleto, validarNombreUsuario } from '../src/utils/validacion-perfil.mjs';

test('acepta nombres de usuario dentro de la regla del perfil', () => {
  assert.equal(validarNombreUsuario('ana_2026'), '');
  assert.equal(validarNombreUsuario('maria.perez'), '');
  assert.equal(validarNombreUsuario('USR123'), '');
});

test('rechaza nombres de usuario demasiado cortos o largos', () => {
  assert.match(validarNombreUsuario('ab'), /entre 3 y 40/);
  assert.match(validarNombreUsuario('a'.repeat(41)), /entre 3 y 40/);
});

test('rechaza caracteres no permitidos en el nombre de usuario', () => {
  assert.match(validarNombreUsuario('ana perez'), /solamente letras/);
  assert.match(validarNombreUsuario('ana@perez'), /solamente letras/);
});

test('acepta nombre completo de 2 a 120 caracteres', () => {
  assert.equal(validarNombreCompleto('Ana Pérez'), '');
  assert.equal(validarNombreCompleto('A'.repeat(120)), '');
});

test('rechaza nombre completo fuera del rango', () => {
  assert.match(validarNombreCompleto('A'), /entre 2 y 120/);
  assert.match(validarNombreCompleto('A'.repeat(121)), /entre 2 y 120/);
});
