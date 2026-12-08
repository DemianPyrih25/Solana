precision highp float;
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vnoise(vec2 p){vec2 i=floor(p);vec2 f=fract(p);vec2 u=f*f*(3.0-2.0*f);return mix(mix(hash(i),hash(i+vec2(1.0,0.0)),u.x),mix(hash(i+vec2(0.0,1.0)),hash(i+vec2(1.0,1.0)),u.x),u.y);}
float fbm(vec2 p){float v=0.0;float a=0.5;for(int i=0;i<4;i++){v+=a*vnoise(p);p=p*2.03+vec2(17.1,9.2);a*=0.5;}return v;}
float ghost(float x,float k){return 0.5+0.13*sin(x*4.1+1.3+k*0.9)+0.06*sin(x*9.3+0.4-k*0.6)+0.04*(vnoise(vec2(x*11.0+k*3.7,3.1))-0.5);}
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
 * @label Sweep light
 * @color
 * @default #F7F6F2
 */
uniform vec3 u_glint;
/**
 * @label Ghost ink
 * @color
 * @default #161615
 */
uniform vec3 u_ink;
/**
 * @label Sweep strength
 * @default 0.7
 * @range 0, 1
 */
uniform float u_sweep;
/**
 * @label Sweep period (s)
 * @default 2.4
 * @range 1.2, 6
 */
uniform float u_period;
/**
 * @label Show chart ghost
 * @default 1
 * @range 0, 1
 */
uniform float u_ghost;
/**
 * @label Ghost alpha
 * @default 0.15
 * @range 0, 0.4
 */
uniform float u_ghostAlpha;
/**
 * @label Phase offset (s)
 * @default 0
 * @range 0, 2.4
 */
uniform float u_offset;
/**
 * @label Grain
 * @default 0.06
 * @range 0, 0.2
 */
uniform float u_grain;
/**
 * @label Speed
 * @default 1
 * @range 0, 4
 */
uniform float u_speed;

void main(){
vec2 px=gl_FragCoord.xy;vec2 R=u_resolution;vec2 uv=px/R;
float t=u_time*u_speed+u_offset;float P=max(u_period,0.5);
float cyc=t/P;float ph=fract(cyc);float k=floor(cyc);
vec2 q=vec2(uv.x*R.x/R.y,uv.y);
float n=fbm(q*1.3+vec2(t*0.010,-t*0.007));
float g=clamp(0.42+0.22*uv.y+0.10*(1.0-uv.x)+0.30*(n-0.5),0.0,1.0);
vec3 c=mix(u_shade,u_light,g);
float v=length((uv-0.5)*vec2(1.0,1.3));c*=1.0-0.05*smoothstep(0.35,0.95,v);
float m=min(R.x,R.y);float pad=clamp(m*0.12,6.0,28.0);
vec2 lo=vec2(pad);vec2 hi=R-vec2(pad);vec2 cu=(px-lo)/(hi-lo);
float inBox=step(0.0,cu.x)*step(cu.x,1.0);
float gp=6.0;float gx=abs(mod(px.x-lo.x,gp)-gp*0.5);
float grid=0.0;float dense=smoothstep(50.0,110.0,hi.y-lo.y);
for(int i=1;i<4;i++){float ly=mix(lo.y,hi.y,float(i)*0.25);float dd=length(vec2(gx-gp*0.5,px.y-ly));float wgt=i==2?1.0:dense;grid=max(grid,wgt*(1.0-smoothstep(0.6,1.3,dd)));}
c=mix(c,u_ink,0.16*grid*inBox*u_ghost);
float out_=1.0-smoothstep(0.86,0.99,ph);
float D=R.x+0.45*R.y;float ctr=mix(-0.25,1.25,ph);
float rev=clamp((ctr*D-0.45*R.y*0.5-lo.x)/(hi.x-lo.x),0.0,1.0);
float e=1.0/(hi.x-lo.x);float gy=ghost(cu.x,k);float dy=(ghost(cu.x+e,k)-ghost(cu.x-e,k))/(2.0*e);
float s=dy*(hi.y-lo.y)/(hi.x-lo.x);float yy=mix(lo.y,hi.y,0.15+0.7*gy);
float d=abs(px.y-yy)/sqrt(1.0+s*s);
float shown=(1.0-smoothstep(rev-0.004,rev,cu.x))*inBox*out_*u_ghost;
float under=step(px.y,yy)*exp(-(yy-px.y)/(0.35*(hi.y-lo.y)));
float fillMask=(1.0-smoothstep(rev-0.08,rev,cu.x))*smoothstep(0.0,0.10,cu.x)*inBox*out_*u_ghost;
c=mix(c,u_ink,0.04*under*fillMask);
c=mix(c,u_ink,u_ghostAlpha*(1.0-smoothstep(0.6,1.5,d))*shown);
vec2 tip=vec2(mix(lo.x,hi.x,rev),mix(lo.y,hi.y,0.15+0.7*ghost(rev,k)));
float td=length(px-tip);
float tipOn=u_ghost*out_*smoothstep(0.0,0.03,rev)*(1.0-smoothstep(0.97,1.0,rev));
c=mix(c,u_ink,1.6*u_ghostAlpha*(1.0-smoothstep(1.8,2.6,td))*tipOn);
float diag=(px.x+0.45*px.y)/D;
float w=0.16;float b=exp(-pow((diag-ctr)/w,2.0));
float edge=exp(-pow((diag-ctr-0.06)/(w*0.45),2.0));
c=mix(c,u_glint,u_sweep*(0.72*b+0.10*edge));
c+=(hash(px)-0.5)*u_grain+(hash(px*0.5+3.7)-0.5)*u_grain*0.4;
gl_FragColor=vec4(c,1.0);
}
