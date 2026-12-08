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
 * @label Price line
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
 * @label Target level
 * @default 0.72
 * @range 0.55, 0.9
 */
uniform float u_target;
/**
 * @label Floor level
 * @default 0.24
 * @range 0.08, 0.4
 */
uniform float u_floor;
/**
 * @label Touch position
 * @default 0.62
 * @range 0.45, 0.8
 */
uniform float u_touchX;
/**
 * @label Ripple strength
 * @default 1
 * @range 0, 2
 */
uniform float u_ripple;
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
 * @label Freeze at second (-1 = live)
 * @default -1
 * @range -1, 10
 */
uniform float u_freeze;
/**
 * @label Cycle offset (s)
 * @default 6.9
 * @range 0, 10
 */
uniform float u_offset;

float seedOf(float k,float s){return hash(vec2(k*7.13+1.7,s*3.31+0.4));}
float path(float x,float xs,float xt,float tgt,float cyc){
float u=clamp((x-xs)/(xt-xs),0.0,1.0);
float y0=0.40+0.10*seedOf(cyc,1.0);
float ease=1.0-pow(1.0-u,1.45);
float ph=6.2831*seedOf(cyc,2.0);
float w=0.05*sin(u*6.5+ph)+0.028*sin(u*13.0-ph*1.7)+0.05*(vnoise(vec2(u*10.0+cyc*13.0,2.3))-0.5)+0.016*(vnoise(vec2(u*38.0+cyc*5.0,8.1))-0.5);
float dip=(0.03+0.05*seedOf(cyc,3.0))*exp(-pow((u-0.3-0.15*seedOf(cyc,4.0))/0.13,2.0));
return mix(y0,tgt,ease)+(w-dip)*pow(1.0-u,1.6);
}

void main(){
vec2 px=gl_FragCoord.xy;vec2 R=u_resolution;vec2 uv=px/R;
float t=u_freeze>=0.0?u_freeze:u_time*u_speed+u_offset;
float P=10.0;float cyc=floor(t/P);float tc=t-cyc*P;
float slowT=u_time*u_speed;
vec2 q=vec2(uv.x*R.x/R.y,uv.y);
float n=fbm(q*1.4+vec2(slowT*0.012,-slowT*0.008));
float g=clamp(0.5*uv.y+0.22*(1.0-uv.x)+0.45*n-0.08,0.0,1.0);
vec3 c=mix(u_shade,u_light,g);
float v=length((uv-0.5)*vec2(1.0,1.3));c*=1.0-0.09*smoothstep(0.3,0.95,v);
c=mix(c,u_up,0.07*smoothstep(u_target,1.0,uv.y));
c=mix(c,u_down,0.07*(1.0-smoothstep(0.0,u_floor,uv.y)));

float xs=0.06;float xt=clamp(u_touchX+0.08*(seedOf(cyc,5.0)-0.5),0.45,0.85);
float rt=tc-6.0;
float touched=step(0.0,rt);
float hold=smoothstep(0.0,0.5,rt);
float settle=smoothstep(0.0,2.5,rt);
float fadeOut=1.0-smoothstep(9.3,9.95,tc);
float fadeIn=smoothstep(0.0,0.6,tc);
vec2 tp=vec2(xt*R.x,u_target*R.y);

float floorA=mix(1.0,0.30,smoothstep(0.0,1.4,rt)*fadeOut);
float pulse=exp(-max(rt,0.0)*1.6)*touched;
float travel=exp(-abs(abs(px.x-tp.x)-max(rt,0.0)*170.0)/26.0)*touched*(1.0-smoothstep(0.4,2.4,rt));

float dT=abs(px.y-u_target*R.y);float dF=abs(px.y-u_floor*R.y);
vec3 upLit=mix(u_up,u_light,0.28);
float haloT=0.10+0.10*pulse+0.03*hold*fadeOut+0.12*travel;
c=mix(c,u_up,haloT*exp(-dT/(18.0+10.0*pulse)));
c=mix(c,u_down,0.10*floorA*exp(-dF/18.0));
vec3 tcol=mix(u_up,upLit,clamp(0.7*pulse+0.9*travel,0.0,1.0));
float tw=1.5+0.7*pulse+0.6*travel;
c=mix(c,tcol,0.95*(1.0-smoothstep(0.6,tw,dT)));
c=mix(c,u_down,0.95*floorA*(1.0-smoothstep(0.6,1.5,dF)));

vec2 de=(px-tp)*vec2(1.0/2.4,1.0);float e=length(de);
float bloom=(0.10*pulse+0.045*hold*fadeOut)*exp(-e/70.0)*touched;
c=mix(c,u_up,bloom);
float rings=0.0;
for(int k=0;k<4;k++){
float rk=rt-0.38*float(k);
if(rk>0.0){
float r=6.0+96.0*(1.0-exp(-1.1*rk));
float life=(1.0-smoothstep(0.2,2.3,rk))*(1.0-0.2*float(k));
float band=exp(-abs(e-r)/(3.0+2.5*rk));
float crisp=1.0-smoothstep(0.4,1.2,abs(e-r));
float stip=step(hash(px*0.73+float(k)*11.0+cyc),0.35+0.45*band);
rings+=life*(0.55*band*stip+0.35*crisp);
}
}
rings*=u_ripple*(0.75+0.5*fbm(px/R.y*6.0+cyc));
c=mix(c,u_up,clamp(0.32*rings,0.0,0.6));

float head=mix(xs+0.015,xt,smoothstep(0.0,1.0,clamp(tc/6.0,0.0,1.0))*0.92+0.08*clamp(tc/6.0,0.0,1.0));
head=min(head,xt);
float ex=1.0/R.x;float y=path(uv.x,xs,xt,u_target,cyc);
float dy=(path(uv.x+ex,xs,xt,u_target,cyc)-path(uv.x-ex,xs,xt,u_target,cyc))/(2.0*ex);
float s=dy*R.y/R.x;float d=abs(px.y-y*R.y)/sqrt(1.0+s*s);
float vis=smoothstep(xs,xs+0.14,uv.x)*(1.0-smoothstep(head-0.0015,head+0.0015,uv.x))*fadeOut*fadeIn;
float below=step(uv.y,y)*exp(-(y-uv.y)*7.0);
c=mix(c,u_ink,0.05*below*vis);
c=mix(c,u_ink,0.88*(1.0-smoothstep(0.7,1.6,d))*vis);

vec2 hp=vec2(head*R.x,path(head,xs,xt,u_target,cyc)*R.y);
float dd=length(px-hp);
float dotA=fadeOut*fadeIn;
vec3 dcol=mix(u_ink,u_up,smoothstep(0.0,0.6,rt));
float nl=step(abs(px.x-hp.x),0.5)*step(0.5,fract(px.y/6.0))*step(px.y,hp.y);
c=mix(c,u_ink,0.14*nl*dotA*(1.0-0.5*hold));
float ringR=9.0+2.0*sin(slowT*0.9)+4.0*pulse;
c=mix(c,dcol,0.22*(1.0-smoothstep(0.5,1.3,abs(dd-ringR)))*dotA);
c=mix(c,dcol,(1.0-smoothstep(3.4+0.6*pulse,4.4+0.6*pulse,dd))*dotA);

c+=(hash(px)-0.5)*u_grain+(hash(px*0.5+3.7)-0.5)*u_grain*0.4;
gl_FragColor=vec4(c,1.0);
}
