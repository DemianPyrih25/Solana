precision highp float;
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vnoise(vec2 p){vec2 i=floor(p);vec2 f=fract(p);vec2 u=f*f*(3.0-2.0*f);return mix(mix(hash(i),hash(i+vec2(1.0,0.0)),u.x),mix(hash(i+vec2(0.0,1.0)),hash(i+vec2(1.0,1.0)),u.x),u.y);}
float fbm(vec2 p){float v=0.0;float a=0.5;for(int i=0;i<5;i++){v+=a*vnoise(p);p=p*2.03+vec2(17.1,9.2);a*=0.5;}return v;}
float horizon(float x,float t,float amp){return amp*(0.6*sin(x*3.1+t*0.18+0.7)+0.4*(vnoise(vec2(x*7.0+t*0.11,2.3))-0.5));}
/**
 * @resolution
 */
uniform vec2 u_resolution;
/**
 * @time
 */
uniform float u_time;
/**
 * @label Paper light
 * @color
 * @default #ECEBE7
 */
uniform vec3 u_light;
/**
 * @label Paper shade
 * @color
 * @default #CBC8C0
 */
uniform vec3 u_shade;
/**
 * @label Ink
 * @color
 * @default #161615
 */
uniform vec3 u_ink;
/**
 * @label Target
 * @color
 * @default #4E7A5D
 */
uniform vec3 u_up;
/**
 * @label Floor
 * @color
 * @default #B5654A
 */
uniform vec3 u_down;
/**
 * @label Band height
 * @default 0.34
 * @range 0.12, 0.7
 */
uniform float u_band;
/**
 * @label Band tint
 * @default 1
 * @range 0, 2
 */
uniform float u_tint;
/**
 * @label Horizon wave
 * @default 0.012
 * @range 0, 0.05
 */
uniform float u_wave;
/**
 * @label Dot position
 * @default 0.64
 * @range 0.1, 0.9
 */
uniform float u_dotX;
/**
 * @label Stipple
 * @default 1
 * @range 0, 1.5
 */
uniform float u_stipple;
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
/**
 * @label Time offset
 * @default 0
 * @range 0, 60
 */
uniform float u_t0;

void main(){
vec2 px=gl_FragCoord.xy;vec2 R=u_resolution;vec2 uv=px/R;float t=u_time*u_speed+u_t0;
vec2 q=vec2(uv.x*R.x/R.y,uv.y);
float n=fbm(q*1.3+vec2(t*0.010,-t*0.007));
float g=clamp(0.55+0.18*uv.y+0.12*(1.0-uv.x)+0.32*(n-0.5),0.0,1.0);
vec3 c=mix(u_shade,u_light,g);
float v=length((uv-0.5)*vec2(1.0,1.6));c*=1.0-0.05*smoothstep(0.35,0.95,v);
float breathe=1.0+0.06*sin(t*0.33);
float hb=u_band*0.5*breathe;
float h=0.5+horizon(uv.x,t,u_wave);
float dy=uv.y-h;
float up=smoothstep(0.0,0.012,dy)*exp(-dy/(hb*0.55))*(1.0-smoothstep(hb*0.7,hb*2.2,dy));
float dn=smoothstep(0.0,0.012,-dy)*exp(dy/(hb*0.55))*(1.0-smoothstep(hb*0.7,hb*2.2,-dy));
float wisp=0.75+0.5*fbm(vec2(uv.x*2.2+t*0.02,uv.y*6.0-t*0.015));
float edgeX=smoothstep(0.0,0.34,uv.x)*smoothstep(0.0,0.34,1.0-uv.x);
float side=0.25+0.75*edgeX;
c=mix(c,u_up,0.20*u_tint*up*wisp*side);
c=mix(c,u_down,0.17*u_tint*dn*wisp*side);
float cell=2.0;vec2 cid=floor(px/cell);float r=hash(cid+7.3);
float dens=(up+dn)*0.32*u_stipple*side*wisp;
float dotm=step(r,dens*0.5);
vec3 sc=dy>0.0?u_up:u_down;
c=mix(c,sc,0.42*dotm);
float e=1.0/R.x;float hy=h*R.y;float s=(horizon(uv.x+e,t,u_wave)-horizon(uv.x-e,t,u_wave))/(2.0*e)*R.y/R.x;
float d=abs(px.y-hy)/sqrt(1.0+s*s);
float lineFade=smoothstep(0.02,0.12,uv.x)*smoothstep(0.02,0.12,1.0-uv.x);
c=mix(c,u_ink,0.86*(1.0-smoothstep(0.55,1.35,d))*lineFade);
float tB=(0.5+hb*1.25)*R.y;float tF=(0.5-hb*1.25)*R.y;
float dash=step(0.5,fract(px.x/7.0));
c=mix(c,u_up,0.22*(1.0-smoothstep(0.4,1.1,abs(px.y-tB)))*dash*lineFade*edgeX);
c=mix(c,u_down,0.22*(1.0-smoothstep(0.4,1.1,abs(px.y-tF)))*dash*lineFade*edgeX);
vec2 np=vec2(u_dotX*R.x,(0.5+horizon(u_dotX,t,u_wave))*R.y);float dd=length(px-np);
c=mix(c,u_ink,1.0-smoothstep(2.8,3.8,dd));
float ring=8.0+2.2*sin(t*0.6);
c=mix(c,u_ink,0.3*(1.0-smoothstep(0.5,1.3,abs(dd-ring))));
float nl=step(abs(px.x-np.x),0.5)*step(0.5,fract(px.y/6.0))*(1.0-smoothstep(hb*1.25*R.y,hb*1.25*R.y+1.0,abs(px.y-np.y)));
c=mix(c,u_ink,0.16*nl);
c+=(hash(px)-0.5)*u_grain+(hash(px*0.5+3.7)-0.5)*u_grain*0.4;
gl_FragColor=vec4(c,1.0);
}