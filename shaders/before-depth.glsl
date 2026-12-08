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
 * @label Ink
 * @color
 * @default #161615
 */
uniform vec3 u_ink;
/**
 * @label Bids
 * @color
 * @default #4E7A5D
 */
uniform vec3 u_up;
/**
 * @label Asks
 * @color
 * @default #B5654A
 */
uniform vec3 u_down;
/**
 * @label Mid price
 * @default 0.5
 * @range 0.3, 0.7
 */
uniform float u_mid;
/**
 * @label Spread (px)
 * @default 5
 * @range 1, 24
 */
uniform float u_spread;
/**
 * @label Depth height
 * @default 0.6
 * @range 0.2, 0.8
 */
uniform float u_depth;
/**
 * @label Stipple density
 * @default 1
 * @range 0.2, 1.6
 */
uniform float u_density;
/**
 * @label Tick rhythm
 * @default 1
 * @range 0, 1
 */
uniform float u_ticks;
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

const float BASE=0.13;
float depth(float s,float side,float t){
float sq=(floor(s*64.0)+0.5)/64.0;
float b=0.42*pow(sq,0.95)+0.14*(1.0-exp(-sq*7.0));
float w=0.0;
for(int i=0;i<5;i++){float fi=float(i);
float pos=0.08+0.84*hash(vec2(fi*3.17+side*11.3,side*7.31+1.7));
float amp=0.02+0.05*hash(vec2(fi*1.9+side*5.1,2.71));
amp*=0.55+0.9*vnoise(vec2(t*0.075+fi*1.73,side*4.1+fi*2.3));
w+=amp*smoothstep(pos-0.006,pos+0.006,sq);}
float br=1.0+0.05*(vnoise(vec2(sq*2.5+t*0.045,side*9.0+t*0.03))-0.5)*2.0;
return BASE+u_depth*(b+w)*br/0.95;
}
void main(){
vec2 px=gl_FragCoord.xy;vec2 R=u_resolution;vec2 uv=px/R;float t=u_time*u_speed;
vec2 q=vec2(uv.x*R.x/R.y,uv.y);
float n=fbm(q*1.3+vec2(t*0.012,-t*0.008));
float g=clamp(0.55*uv.y+0.12+0.45*n-0.05,0.0,1.0);
vec3 c=mix(u_shade,u_light,g);
float v=length((uv-0.5)*vec2(1.0,1.3));c*=1.0-0.08*smoothstep(0.3,0.95,v);
float xm=(u_mid+0.006*sin(t*0.33)+0.004*(vnoise(vec2(t*0.09,5.0))-0.5))*R.x;
float dx=px.x-xm;float side=dx<0.0?0.0:1.0;
float hw=max(xm,R.x-xm);
float gap=u_spread;
float s=max(abs(dx)-gap,0.0)/hw;
float in0=step(gap,abs(dx));
float h=depth(s,side,t)*R.y;
float hl=depth(max(abs(dx-1.0)-gap,0.0)/hw,side,t)*R.y;
float hr=depth(max(abs(dx+1.0)-gap,0.0)/hw,side,t)*R.y;
vec3 tone=side<0.5?u_up:u_down;
float y0=BASE*R.y;
float inside=step(px.y,h)*step(y0,px.y)*in0;
float rel=clamp((px.y-y0)/max(h-y0,1.0),0.0,1.0);
float breath=0.5+0.5*sin(t*0.42+s*5.0+side*2.0);
c=mix(c,tone,inside*(0.05+0.07*pow(s,0.7))*(1.0-0.5*rel));
float fz=(h-px.y)/R.y;
float soft=smoothstep(0.0,0.05+0.02*breath,fz);
float dens=(0.08+0.46*pow(s,0.8))*(1.08-0.6*rel)*u_density*(0.35+0.65*soft);
vec2 cell=floor(px);
float r=hash(cell+side*31.0);
float st=step(r,dens)*inside;
vec3 dc=mix(tone,u_ink,0.28);
c=mix(c,dc,st*0.5);
float ab=max(px.y-h,0.0);
c=mix(c,tone,(1.0-inside)*in0*step(y0,px.y)*(0.05+0.03*breath)*exp(-ab/22.0));
float hn=dx<0.0?hr:hl;float lo=min(hn,h);float hi=max(hn,h);
float edge=step(lo-0.5,px.y)*step(px.y,hi+0.5)*step(y0,px.y)*in0;
c=mix(c,mix(tone,u_ink,0.4),edge*0.8);
float cg=step(abs(px.x-xm),0.5)*step(y0,px.y)*step(px.y,R.y*0.9);
c=mix(c,u_ink,0.85*cg);
float gp=step(abs(dx),gap)*step(y0,px.y)*step(px.y,R.y*0.9)*(1.0-cg);
c=mix(c,u_light,0.35*gp);
float cap=step(abs(px.y-R.y*0.9),0.5)*step(abs(dx),gap+3.0);
c=mix(c,u_ink,0.85*cap);
vec2 mp=vec2(xm,R.y*0.9);float md=length(px-mp);
c=mix(c,u_ink,1.0-smoothstep(2.6,3.6,md));
float ring=8.0+2.0*sin(t*0.5);
c=mix(c,u_ink,0.2*(1.0-smoothstep(0.5,1.3,abs(md-ring))));
c=mix(c,u_ink,0.55*step(abs(px.y-y0),0.5));
float tk=mod(px.x-xm+0.5,12.0);float tk5=mod(px.x-xm+0.5,60.0);
float tl=tk5<1.0?9.0:4.0;
float tick=step(tk,1.0)*step(y0-tl,px.y)*step(px.y,y0)*u_ticks;
c=mix(c,u_ink,0.32*tick);
float gl=step(mod(px.y-y0+0.5,R.y*0.18),1.0)*step(y0+2.0,px.y)*step(0.5,fract(px.x/6.0));
c=mix(c,u_ink,0.045*gl);
c+=(hash(px)-0.5)*u_grain+(hash(px*0.5+3.7)-0.5)*u_grain*0.4;
gl_FragColor=vec4(c,1.0);
}
