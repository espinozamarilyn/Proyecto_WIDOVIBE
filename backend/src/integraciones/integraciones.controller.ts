import { Body, Controller, Delete, Get, Headers, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { IntegracionesService } from './integraciones.service';
import { TokenIntegracionDto } from './dto/token-integracion.dto';
import { CrearSesionIntegracionDto } from './dto/crear-sesion-integracion.dto';
import { CrearConversacionIntegracionDto } from './dto/crear-conversacion-integracion.dto';
import { CrearMensajeIntegracionDto } from './dto/crear-mensaje-integracion.dto';
import { ActualizarEstadoIntegracionDto } from './dto/actualizar-estado-integracion.dto';
import { IntegracionesComunidadesService } from './integraciones-comunidades.service';
import { IntegracionesMeetService } from './integraciones-meet.service';
import { CrearComunidadIntegracionDto } from './dto/crear-comunidad-integracion.dto';
import { CrearCanalIntegracionDto } from './dto/crear-canal-integracion.dto';
import { ResponderSolicitudComunidadDto } from './dto/responder-solicitud-comunidad.dto';
import { CrearReunionIntegracionDto } from './dto/crear-reunion-integracion.dto';
import { EnviarSenalMeetDto } from './dto/enviar-senal-meet.dto';
import { ActualizarPermisoCanalIntegracionDto } from './dto/actualizar-permiso-canal-integracion.dto';
import { InvitarParticipantesMeetDto } from './dto/invitar-participantes-meet.dto';
import { ActualizarRolMiembroComunidadIntegracionDto } from './dto/actualizar-rol-miembro-comunidad-integracion.dto';
import { IntegracionClaims, IntegracionClientGuard, IntegracionUsuarioGuard } from './integracion.guard';

interface RequestIntegracion extends Request { integracion: IntegracionClaims; }

@Controller('integraciones/v1')
export class IntegracionesController {
  constructor(
    private readonly service: IntegracionesService,
    private readonly comunidades: IntegracionesComunidadesService,
    private readonly meet: IntegracionesMeetService,
  ) {}

  @Post('token')
  emitirToken(@Body() dto: TokenIntegracionDto, @Headers('origin') origin?: string) {
    return this.service.emitirTokenCliente(dto.clientId, dto.clientSecret, origin);
  }

  @UseGuards(IntegracionClientGuard)
  @Post('session')
  crearSesion(@Req() req: RequestIntegracion, @Body() dto: CrearSesionIntegracionDto) {
    return this.service.crearSesion(req.integracion, dto);
  }

  @UseGuards(IntegracionUsuarioGuard)
  @Get('capabilities')
  capabilities(@Req() req: RequestIntegracion) {
    const scopes = req.integracion.scopes ?? [];
    return {
      scopes,
      modules: {
        chat: scopes.includes('chat:read') && scopes.includes('chat:write'),
        communities: scopes.includes('community:read'),
        meet: scopes.includes('meet:read') && scopes.includes('meet:write'),
      },
      permissions: {
        canReadProfile: scopes.includes('profile:read'),
        canReplyAsApplication: scopes.includes('chat:reply'),
        canManageCommunities: scopes.includes('community:write'),
      },
    };
  }

  @UseGuards(IntegracionUsuarioGuard)
  @Get('me')
  perfil(@Req() req: RequestIntegracion) { return this.service.obtenerPerfil(req.integracion); }

  @UseGuards(IntegracionUsuarioGuard)
  @Get('users')
  buscarUsuarios(@Req() req: RequestIntegracion, @Query('search') search?: string) {
    return this.service.buscarUsuarios(req.integracion, search);
  }

  @UseGuards(IntegracionUsuarioGuard)
  @Get('conversations')
  conversaciones(@Req() req: RequestIntegracion) { return this.service.listarConversaciones(req.integracion); }

  @UseGuards(IntegracionUsuarioGuard)
  @Post('conversations')
  crearConversacion(@Req() req: RequestIntegracion, @Body() dto: CrearConversacionIntegracionDto) {
    return this.service.crearConversacion(req.integracion, dto);
  }

  @UseGuards(IntegracionUsuarioGuard)
  @Get('conversations/:id/messages')
  mensajes(@Req() req: RequestIntegracion, @Param('id') id: string) {
    return this.service.listarMensajes(req.integracion, id);
  }

  @UseGuards(IntegracionUsuarioGuard)
  @Post('conversations/:id/messages')
  enviarMensaje(@Req() req: RequestIntegracion, @Param('id') id: string, @Body() dto: CrearMensajeIntegracionDto) {
    return this.service.crearMensaje(req.integracion, id, dto);
  }


  // Comunidades externas: los datos viven aislados por proyecto integrado.
  @UseGuards(IntegracionUsuarioGuard)
  @Get('communities')
  listarComunidades(@Req() req: RequestIntegracion) {
    return this.comunidades.listar(req.integracion);
  }

  @UseGuards(IntegracionUsuarioGuard)
  @Post('communities')
  crearComunidad(@Req() req: RequestIntegracion, @Body() dto: CrearComunidadIntegracionDto) {
    return this.comunidades.crear(req.integracion, dto);
  }

  @UseGuards(IntegracionUsuarioGuard)
  @Get('communities/:id')
  obtenerComunidad(@Req() req: RequestIntegracion, @Param('id') id: string) {
    return this.comunidades.obtener(req.integracion, id);
  }

  @UseGuards(IntegracionUsuarioGuard)
  @Delete('communities/:id')
  eliminarComunidad(@Req() req: RequestIntegracion, @Param('id') id: string) {
    return this.comunidades.eliminar(req.integracion, id);
  }

  @UseGuards(IntegracionUsuarioGuard)
  @Post('communities/:id/join')
  unirseComunidad(@Req() req: RequestIntegracion, @Param('id') id: string) {
    return this.comunidades.unirse(req.integracion, id);
  }

  @UseGuards(IntegracionUsuarioGuard)
  @Post('communities/:id/leave')
  salirComunidad(@Req() req: RequestIntegracion, @Param('id') id: string) {
    return this.comunidades.salir(req.integracion, id);
  }

  @UseGuards(IntegracionUsuarioGuard)
  @Get('communities/:id/channels')
  listarCanales(@Req() req: RequestIntegracion, @Param('id') id: string) {
    return this.comunidades.listarCanales(req.integracion, id);
  }

  @UseGuards(IntegracionUsuarioGuard)
  @Post('communities/:id/channels')
  crearCanal(@Req() req: RequestIntegracion, @Param('id') id: string, @Body() dto: CrearCanalIntegracionDto) {
    return this.comunidades.crearCanal(req.integracion, id, dto);
  }

  @UseGuards(IntegracionUsuarioGuard)
  @Get('communities/:id/members')
  listarMiembrosComunidad(@Req() req: RequestIntegracion, @Param('id') id: string) {
    return this.comunidades.listarMiembros(req.integracion, id);
  }

  @UseGuards(IntegracionUsuarioGuard)
  @Patch('communities/:id/members/:externalUserId/role')
  actualizarRolMiembroComunidad(
    @Req() req: RequestIntegracion,
    @Param('id') id: string,
    @Param('externalUserId') externalUserId: string,
    @Body() dto: ActualizarRolMiembroComunidadIntegracionDto,
  ) {
    return this.comunidades.actualizarRolMiembro(req.integracion, id, externalUserId, dto.rol);
  }

  @UseGuards(IntegracionUsuarioGuard)
  @Get('communities/:id/requests')
  listarSolicitudesComunidad(@Req() req: RequestIntegracion, @Param('id') id: string) {
    return this.comunidades.listarSolicitudes(req.integracion, id);
  }

  @UseGuards(IntegracionUsuarioGuard)
  @Patch('communities/:id/requests/:requestId')
  responderSolicitudComunidad(
    @Req() req: RequestIntegracion,
    @Param('id') id: string,
    @Param('requestId') requestId: string,
    @Body() dto: ResponderSolicitudComunidadDto,
  ) {
    return this.comunidades.responderSolicitud(req.integracion, id, requestId, dto.estado);
  }

  @UseGuards(IntegracionUsuarioGuard)
  @Get('channels/:id/permissions')
  listarPermisosCanal(@Req() req: RequestIntegracion, @Param('id') id: string) {
    return this.comunidades.listarPermisosCanal(req.integracion, id);
  }

  @UseGuards(IntegracionUsuarioGuard)
  @Patch('channels/:id/permissions')
  actualizarPermisoCanal(
    @Req() req: RequestIntegracion,
    @Param('id') id: string,
    @Body() dto: ActualizarPermisoCanalIntegracionDto,
  ) {
    return this.comunidades.actualizarPermisoCanal(req.integracion, id, dto);
  }

  @UseGuards(IntegracionUsuarioGuard)
  @Get('channels/:id/messages')
  listarMensajesCanal(@Req() req: RequestIntegracion, @Param('id') id: string) {
    return this.comunidades.listarMensajesCanal(req.integracion, id);
  }

  @UseGuards(IntegracionUsuarioGuard)
  @Post('channels/:id/messages')
  enviarMensajeCanal(@Req() req: RequestIntegracion, @Param('id') id: string, @Body() dto: CrearMensajeIntegracionDto) {
    return this.comunidades.crearMensajeCanal(req.integracion, id, dto.contenido);
  }

  // Reuniones integradas: señalización WebRTC por API, con participantes aislados por proyecto.
  @UseGuards(IntegracionUsuarioGuard)
  @Get('meetings')
  listarReuniones(@Req() req: RequestIntegracion) {
    return this.meet.listar(req.integracion);
  }

  @UseGuards(IntegracionUsuarioGuard)
  @Post('meetings')
  crearReunion(@Req() req: RequestIntegracion, @Body() dto: CrearReunionIntegracionDto) {
    return this.meet.crear(req.integracion, dto);
  }

  @UseGuards(IntegracionUsuarioGuard)
  @Get('meetings/:codigo')
  obtenerReunion(@Req() req: RequestIntegracion, @Param('codigo') codigo: string) {
    return this.meet.obtenerDetalle(req.integracion, codigo);
  }

  @UseGuards(IntegracionUsuarioGuard)
  @Post('meetings/:codigo/invite')
  invitarParticipantesMeet(
    @Req() req: RequestIntegracion,
    @Param('codigo') codigo: string,
    @Body() dto: InvitarParticipantesMeetDto,
  ) {
    return this.meet.invitar(req.integracion, codigo, dto);
  }

  @UseGuards(IntegracionUsuarioGuard)
  @Post('meetings/:codigo/join')
  unirseReunion(@Req() req: RequestIntegracion, @Param('codigo') codigo: string) {
    return this.meet.unirse(req.integracion, codigo);
  }

  @UseGuards(IntegracionUsuarioGuard)
  @Post('meetings/:codigo/heartbeat')
  heartbeatMeet(@Req() req: RequestIntegracion, @Param('codigo') codigo: string) {
    return this.meet.heartbeat(req.integracion, codigo);
  }

  @UseGuards(IntegracionUsuarioGuard)
  @Post('meetings/:codigo/leave')
  salirReunion(@Req() req: RequestIntegracion, @Param('codigo') codigo: string) {
    return this.meet.salir(req.integracion, codigo);
  }

  @UseGuards(IntegracionUsuarioGuard)
  @Post('meetings/:codigo/end')
  finalizarReunion(@Req() req: RequestIntegracion, @Param('codigo') codigo: string) {
    return this.meet.finalizar(req.integracion, codigo);
  }

  @UseGuards(IntegracionUsuarioGuard)
  @Get('meetings/:codigo/signals')
  recibirSenalesMeet(@Req() req: RequestIntegracion, @Param('codigo') codigo: string, @Query('after') after?: string) {
    return this.meet.recibirSenales(req.integracion, codigo, after);
  }

  @UseGuards(IntegracionUsuarioGuard)
  @Post('meetings/:codigo/signals')
  enviarSenalesMeet(@Req() req: RequestIntegracion, @Param('codigo') codigo: string, @Body() dto: EnviarSenalMeetDto) {
    return this.meet.enviarSenal(req.integracion, codigo, dto);
  }

  // Bandeja de soporte para el backend del proyecto anfitrión. Solo permite
  // consultar conversaciones pertenecientes al proyecto del token cliente.
  @UseGuards(IntegracionClientGuard)
  @Get('support/conversations')
  conversacionesSoporte(
    @Req() req: RequestIntegracion,
    @Query('estado') estado?: string,
    @Query('limite') limite?: string,
  ) {
    return this.service.listarConversacionesSoporte(req.integracion, estado, limite);
  }

  @UseGuards(IntegracionClientGuard)
  @Get('support/conversations/:id/messages')
  mensajesSoporte(@Req() req: RequestIntegracion, @Param('id') id: string) {
    return this.service.listarMensajesSoporte(req.integracion, id);
  }

  @UseGuards(IntegracionClientGuard)
  @Patch('support/conversations/:id/status')
  actualizarEstadoSoporte(
    @Req() req: RequestIntegracion,
    @Param('id') id: string,
    @Body() dto: ActualizarEstadoIntegracionDto,
  ) {
    return this.service.actualizarEstadoSoporte(req.integracion, id, dto.estado);
  }

  @UseGuards(IntegracionClientGuard)
  @Post('conversations/:id/replies')
  responderDesdeAplicacion(@Req() req: RequestIntegracion, @Param('id') id: string, @Body() dto: CrearMensajeIntegracionDto) {
    return this.service.crearRespuestaAplicacion(req.integracion, id, dto);
  }
}
