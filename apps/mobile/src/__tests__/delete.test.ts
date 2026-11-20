import { describe, expect, it } from 'vitest';
import { deleteQuestion, deletedText, touchedByDelete, type DeleteResult } from '../lib/delete';

const done = (over: Partial<DeleteResult>): DeleteResult => ({ items: [], containers: [], missing: 0, ...over });

describe('asking before everything ticked is deleted', () => {
  it('names the one item, as deleting it from its own row does', () => {
    expect(deleteQuestion({ items: ['M3 × 12 screws'], containers: [] })).toEqual({ title: 'Delete this item?', message: 'M3 × 12 screws\n\nThis cannot be undone.' });
  });
  it('counts several items and lists the first few by name', () => {
    expect(deleteQuestion({ items: ['Blue tape', 'HDMI cable'], containers: [] })).toEqual({ title: 'Delete 2 items?', message: 'Blue tape\nHDMI cable\n\nThis cannot be undone.' });
    const many = deleteQuestion({ items: ['One', 'Two', 'Three', 'Four', 'Five', 'Six'], containers: [] });
    expect(many.title).toBe('Delete 6 items?');
    expect(many.message).toBe('One\nTwo\nThree\nFour\nand 2 more\n\nThis cannot be undone.');
  });
  it('says what becomes of the things inside a container', () => {
    expect(deleteQuestion({ items: [], containers: [{ name: 'Crate 5', hasContents: true }], parentName: 'Rack Left' })).toEqual({ title: 'Delete Crate 5?', message: 'Everything inside moves up to Rack Left. Nothing inside is deleted.' });
    expect(deleteQuestion({ items: [], containers: [{ name: 'Crate 5' }], parentName: 'Rack Left' })).toEqual({ title: 'Delete Crate 5?', message: 'It is empty, so nothing else changes.' });
    expect(deleteQuestion({ items: [], containers: [{ name: 'Crate 5', hasContents: true }, { name: 'Crate 6' }], parentName: 'Rack Left' })).toEqual({ title: 'Delete 2 containers?', message: 'Crate 5\nCrate 6\n\nEverything inside them moves up to Rack Left. Nothing inside is deleted.' });
    expect(deleteQuestion({ items: [], containers: [{ name: 'Crate 5' }, { name: 'Crate 6' }] }).message).toBe('Crate 5\nCrate 6\n\nThey are empty, so nothing else changes.');
    expect(deleteQuestion({ items: [], containers: [{ name: 'Workshop', hasContents: true }] }).message).toBe('Everything inside moves up to the top level. Nothing inside is deleted.');
  });
  it('says what happens to each kind when items and containers are ticked together', () => {
    expect(deleteQuestion({ items: ['Blue tape', 'HDMI cable'], containers: [{ name: 'Crate 5', hasContents: true }], parentName: 'Rack Left' })).toEqual({
      title: 'Delete 2 items and 1 container?',
      message: 'The 2 items are deleted for good.\n\nEverything inside Crate 5 moves up to Rack Left. Nothing inside is deleted.\n\nThis cannot be undone.',
    });
    expect(deleteQuestion({ items: ['Blue tape'], containers: [{ name: 'Crate 5' }, { name: 'Crate 6' }], parentName: 'Rack Left' })).toEqual({
      title: 'Delete 1 item and 2 containers?',
      message: 'Blue tape is deleted for good.\n\nThe 2 containers are empty, so nothing else changes.\n\nThis cannot be undone.',
    });
    expect(deleteQuestion({ items: ['Blue tape'], containers: [{ name: 'Crate 5' }], parentName: 'Rack Left' }).message).toBe('Blue tape is deleted for good.\n\nCrate 5 is empty, so nothing else changes.\n\nThis cannot be undone.');
    expect(deleteQuestion({ items: ['Blue tape'], containers: [{ name: 'Crate 5', hasContents: true }, { name: 'Crate 6' }], parentName: 'Rack Left' }).message).toContain('Everything inside the 2 containers moves up to Rack Left.');
  });
});

describe('saying what was deleted', () => {
  it('words it by how much went', () => {
    expect(deletedText(done({ items: [{ id: 'i1', from: 'a' }] }))).toBe('Item deleted');
    expect(deletedText(done({ items: [{ id: 'i1', from: 'a' }, { id: 'i2', from: null }] }))).toBe('2 items deleted');
    expect(deletedText(done({ containers: [{ id: 'c1', from: 'a' }] }))).toBe('Container deleted');
    expect(deletedText(done({ items: [{ id: 'i1', from: 'a' }], containers: [{ id: 'c1', from: 'a' }, { id: 'c2', from: 'a' }] }))).toBe('1 item and 2 containers deleted');
    expect(deletedText(done({ missing: 2 }))).toBe('Already deleted');
    expect(deletedText(done({}))).toBe('Nothing to delete');
  });
  it('lists the places whose pages changed', () => {
    expect(touchedByDelete(done({ items: [{ id: 'i1', from: 'a' }, { id: 'i2', from: null }], containers: [{ id: 'c1', from: 'b' }] })).sort()).toEqual(['a', 'b', 'c1']);
  });
});
