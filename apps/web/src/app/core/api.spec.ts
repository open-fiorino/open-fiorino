import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ApplicationRef, Injector, runInInjectionContext } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { get } from './api';

describe('get', () => {
  const setUp = () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const http = TestBed.inject(HttpTestingController);
    const read = runInInjectionContext(TestBed.inject(Injector), () =>
      get<{ n: number }>(() => ({ url: 'things' })),
    );
    const settle = () => TestBed.inject(ApplicationRef).tick();
    return { http, read, settle };
  };

  it('gives no value instead of throwing after an error, and still tells the error', async () => {
    const { http, read, settle } = setUp();
    settle();
    http.expectOne('/api/things').flush({ message: 'x' }, { status: 500, statusText: 'Fault' });
    await TestBed.inject(ApplicationRef).whenStable();
    expect(read.status()).toBe('error');
    expect(() => read.value()).not.toThrow();
    expect(read.value()).toBeUndefined();
    expect(read.hasValue()).toBe(false);
    expect(read.error()).toBeTruthy();
    http.verify();
  });

  it('gives the value after a reload once the server answers', async () => {
    const { http, read, settle } = setUp();
    settle();
    http.expectOne('/api/things').flush(null, { status: 500, statusText: 'Fault' });
    await TestBed.inject(ApplicationRef).whenStable();
    read.reload();
    settle();
    http.expectOne('/api/things').flush({ n: 7 });
    await TestBed.inject(ApplicationRef).whenStable();
    expect(read.error()).toBeUndefined();
    expect(read.value()).toEqual({ n: 7 });
    read.value.set({ n: 8 });
    expect(read.value()).toEqual({ n: 8 });
    http.verify();
  });
});
