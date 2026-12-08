precision highp float;
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vnoise(vec2 p){vec2 i=floor(p);vec2 f=fract(p);vec2 u=f*f*(3.0-2.0*f);return mix(mix(hash(i),hash(i+vec2(1.0,0.0)),u.x),mix(hash(i+vec2(0.0,1.0)),hash(i+vec2(1.0,1.0)),u.x),u.y);}
float fbm(vec2 p){float v=0.0;float a=0.5;for(int i=0;i<5;i++){v+=a*vnoise(p);p=p*2.03+vec2(17.1,9.2);a*=0.5;}return v;}
/**
 * @resolution
 */
uniform vec2 u_resolution;
/**
 * @time
 */
uniform float u_time;
/**
 * @label Field light
 * @color
 * @default #E9E7E2
 */
uniform vec3 u_light;
/**
 * @label Field shade
 * @color
 * @default #CBC8C0
 */
uniform vec3 u_shade;
/**
 * @label Boundary line
 * @color
 * @default #161615
 */
uniform vec3 u_ink;
/**
 * @label Target side
 * @color
 * @default #4E7A5D
 */
uniform vec3 u_up;
/**
 * @label Floor side
 * @color
 * @default #B5654A
 */
uniform vec3 u_down;
/**
 * @label Chance (target share)
 * @default 0.319
 * @range 0.02, 0.98
 */
uniform float u_chance;
/**
 * @label Live drift
 * @default 0.03
 * @range 0, 0.08
 */
uniform float u_drift;
/**
 * @label Tint strength
 * @default 1
 * @range 0, 2
 */
uniform float u_tint;
/**
 * @label Bar mode (split left/right)
 * @default 0
 * @range 0, 1
 */
uniform float u_vertical;
/**
 * @label Show now dot
 * @default 1
 * @range 0, 1
 */
uniform float u_showDot;
/**
 * @label Grain
 * @default 0.07
 * @range 0, 0.2
 */
uniform float u_grain;
/**
 * @label Speed
 * @default 1
 * @range 0, 4
 */
uniform float u_speed;

float bnd(float a,float t,float k){
float drift=u_drift*(0.55*sin(t*0.42+0.7)+0.9*(vnoise(vec2(t*0.11,3.7))-0.5)+0.5*(vnoise(vec2(t*0.29,8.3))-0.5));
float w=0.034*(vnoise(vec2(a*k*1.6+t*0.05,t*0.031+1.3))-0.5)+0.012*(vnoise(vec2(a*k*5.3-t*0.09,5.1))-0.5)+0.003*(vnoise(vec2(a*k*17.0+t*0.2,2.2))-0.5);
return clamp(u_chance+drift+w,0.0,1.0);
}

void main(){
vec2 px=gl_FragCoord.xy;vec2 R=u_resolution;vec2 uv=px/R;float t=u_time*u_speed;
bool vt=u_vertical>0.5;
float a=vt?uv.y:uv.x;float s=vt?uv.x:1.0-uv.y;
float La=vt?R.y:R.x;float Lb=vt?R.x:R.y;
float k=La/Lb;
vec2 P=vec2(a*La,s*Lb);
vec2 q=vec2(uv.x*R.x/R.y,uv.y);
float n=fbm(q*1.4+vec2(t*0.012,-t*0.008));
float g=clamp(0.5*uv.y+0.22*(1.0-uv.x)+0.45*n-0.08,0.0,1.0);
vec3 c=mix(u_shade,u_light,g);
float v=length((uv-0.5)*vec2(1.0,1.3));c*=1.0-0.08*smoothstep(0.3,0.95,v);
float e=1.0/La;float b=bnd(a,t,k);
float sl=(bnd(a+e,t,k)-bnd(a-e,t,k))/(2.0*e)*Lb/La;
float sd=(b*Lb-P.y)/sqrt(1.0+sl*sl);
float ad=abs(sd);
float wisp=(fbm(vec2(P.x/Lb*4.2+t*0.03,P.y/Lb*3.4-t*0.02))-0.5)*Lb*0.2;
float jit=(hash(px+7.3)-0.5)*34.0;
float side=smoothstep(-22.0,22.0,sd+wisp+jit);
float near=exp(-ad/(0.2*Lb));
float far=smoothstep(0.35,1.0,abs(s-b));
float amt=u_tint*(0.03+0.19*near+0.035*far);
vec3 tint=mix(u_down,u_up,side);
c=mix(c,tint,amt);
float seam=exp(-ad/5.0)*0.06*u_tint;c=mix(c,u_ink,seam*0.25);
float ec=abs(fract(sd/18.0+0.5)-0.5)*18.0;float echo=(1.0-smoothstep(0.4,1.2,ec))*smoothstep(4.0,10.0,ad)*exp(-ad/26.0);
c=mix(c,u_ink,0.09*echo);
float mid=step(0.5,fract(P.x/6.0))*(1.0-smoothstep(0.3,0.9,abs(P.y-0.5*Lb)));
c=mix(c,u_ink,0.08*mid);
c=mix(c,u_ink,0.86*(1.0-smoothstep(0.6,1.5,ad)));
float an=0.6+0.2*sin(t*0.33+1.1)+0.07*(vnoise(vec2(t*0.17,9.1))-0.5);
vec2 np=vec2(an*La,bnd(an,t,k)*Lb);
float dd=length(P-np);float ds=clamp(min(R.x,R.y)/90.0,0.5,1.0);
float nl=step(abs(P.x-np.x),0.5)*step(0.5,fract(P.y/6.0));
c=mix(c,u_ink,0.16*nl*u_showDot);
c=mix(c,u_ink,(1.0-smoothstep(3.2*ds,3.2*ds+1.0,dd))*u_showDot);
float ring=(9.0+2.5*sin(t*1.1))*ds;
c=mix(c,u_ink,0.22*(1.0-smoothstep(0.5,1.3,abs(dd-ring)))*u_showDot);
c+=(hash(px)-0.5)*u_grain+(hash(px*0.5+3.7)-0.5)*u_grain*0.4;
gl_FragColor=vec4(c,1.0);
}
