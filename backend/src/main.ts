import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { join } from 'path';
import * as express from 'express';
import type { Request, Response, NextFunction } from 'express';
import { SistemaExceptionFilter } from './admin/sistema-exception.filter';
import { EventosSistemaService } from './admin/eventos-sistema.service';
import { PrismaService } from './prisma/prisma.service';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  app.setGlobalPrefix('api');

  // Express solo debe confiar en la IP reenviada cuando el despliegue está
  // detrás de un proxy inverso controlado por el operador.
  const confiarEnProxy = ['1', 'true', 'yes'].includes(
    (process.env.TRUST_PROXY || '').trim().toLowerCase(),
  );
  if (confiarEnProxy) {
    const saltos = Number.parseInt(process.env.TRUST_PROXY_HOPS || '1', 10);
    app.getHttpAdapter().getInstance().set(
      'trust proxy',
      Number.isInteger(saltos) && saltos >= 1 && saltos <= 5 ? saltos : 1,
    );
  }

  // Las fotos de perfil son recursos públicos con nombre UUID no predecible.
  // La información del perfil sigue protegida por JWT.
  app.use('/uploads/perfiles', express.static(join(process.cwd(), 'uploads', 'perfiles'), {
    fallthrough: false,
    immutable: true,
    maxAge: '1d',
    setHeaders: (res) => res.setHeader('X-Content-Type-Options', 'nosniff'),
  }));

  const prisma = app.get(PrismaService);
  const origenesLocales = new Set(
    (process.env.FRONTEND_URL || 'http://localhost:4321,http://localhost:4322')
      .split(',').map((origen) => origen.trim()).filter(Boolean),
  );
  app.enableCors({
    origin: (origin: string | undefined, callback: (error: Error | null, allowed?: boolean) => void) => {
      if (!origin || origenesLocales.has(origin)) return callback(null, true);
      void prisma.$queryRaw<Array<{ id: bigint }>>`
        SELECT id FROM proyectos_integrados
        WHERE estado = 'activo' AND FIND_IN_SET(${origin}, REPLACE(origen_permitido, ' ', '')) > 0
        LIMIT 1
      `.then((proyectos) => callback(null, proyectos.length > 0))
        .catch((error: Error) => callback(error, false));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    maxAge: 600,
  });

  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    next();
  });

  app.useGlobalFilters(new SistemaExceptionFilter(app.get(EventosSistemaService)));

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  const port = Number.parseInt(process.env.PORT || '3013', 10);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('La variable PORT debe ser un puerto válido entre 1 y 65535.');
  }

  await app.listen(port);

  console.log(`Wydovibe API ejecutándose en http://localhost:${port}/api`);
}

bootstrap();