precision highp float;
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vnoise(vec2 p){vec2 i=floor(p);vec2 f=fract(p);vec2 u=f*f*(3.0-2.0*f);return mix(mix(hash(i),hash(i+vec2(1.0,0.0)),u.x),mix(hash(i+vec2(0.0,1.0)),hash(i+vec2(1.0,1.0)),u.x),u.y);}
float fbm(vec2 p){float v=0.0;float a=0.5;for(int i=0;i<5;i++){v+=a*vnoise(p);p=p*2.03+vec2(17.1,9.2);a*=0.5;}return v;}
float price(float x,float t){return 0.5+0.11*sin(x*4.3+t*0.21+1.3)+0.06*sin(x*9.7-t*0.13+0.4)+0.035*(vnoise(vec2(x*12.0+t*0.3,3.1))-0.5)+0.008*(vnoise(vec2(x*40.0+t*0.5,7.7))-0.5);}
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
 * @default 0.77
 * @range 0.6, 0.95
 */
uniform float u_target;
/**
 * @label Floor level
 * @default 0.23
 * @range 0.05, 0.4
 */
uniform float u_floor;
/**
 * @label Line starts at
 * @default 0
 * @range 0, 0.7
 */
uniform float u_start;
/**
 * @label Now position
 * @default 0.8
 * @range 0.5, 0.95
 */
uniform float u_now;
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
 * @label Show drawn line
 * @default 0
 * @range 0, 1
 */
uniform float u_showLine;

void main(){
vec2 px=gl_FragCoord.xy;vec2 R=u_resolution;vec2 uv=px/R;float t=u_time*u_speed;
vec2 q=vec2(uv.x*R.x/R.y,uv.y);
float n=fbm(q*1.4+vec2(t*0.012,-t*0.008));
float g=clamp(0.5*uv.y+0.22*(1.0-uv.x)+0.45*n-0.08,0.0,1.0);
vec3 c=mix(u_shade,u_light,g);
float v=length((uv-0.5)*vec2(1.0,1.3));c*=1.0-0.09*smoothstep(0.3,0.95,v);
c=mix(c,u_up,0.07*smoothstep(u_target,1.0,uv.y));
c=mix(c,u_down,0.07*(1.0-smoothstep(0.0,u_floor,uv.y)));
float dT=abs(px.y-u_target*R.y);float dF=abs(px.y-u_floor*R.y);
float lv=u_start<0.01?1.0:smoothstep(u_start-0.12,u_start+0.04,uv.x);
c=mix(c,u_up,0.10*exp(-dT/18.0)*lv);c=mix(c,u_down,0.10*exp(-dF/18.0)*lv);
c=mix(c,u_up,0.95*(1.0-smoothstep(0.6,1.5,dT))*lv);
c=mix(c,u_down,0.95*(1.0-smoothstep(0.6,1.5,dF))*lv);
float e=1.0/R.x;float y=price(uv.x,t);float dy=(price(uv.x+e,t)-price(uv.x-e,t))/(2.0*e);
float s=dy*R.y/R.x;float d=abs(px.y-y*R.y)/sqrt(1.0+s*s);
float fade=smoothstep(u_start,u_start+0.18,uv.x)*u_showLine;float past=1.0-smoothstep(u_now,u_now+0.002,uv.x);
float below=step(uv.y,y)*exp(-(y-uv.y)*7.0);
c=mix(c,u_ink,0.05*below*fade*past);
c=mix(c,u_ink,0.88*(1.0-smoothstep(0.7,1.6,d))*fade*past);
vec2 np=vec2(u_now*R.x,price(u_now,t)*R.y);float dd=length(px-np);
float nl=step(abs(px.x-np.x),0.5)*step(0.5,fract(px.y/6.0));
c=mix(c,u_ink,0.18*nl*fade);
c=mix(c,u_ink,(1.0-smoothstep(3.2,4.2,dd))*fade);
float ring=9.0+2.5*sin(t*1.1);
c=mix(c,u_ink,0.22*(1.0-smoothstep(0.5,1.3,abs(dd-ring)))*fade);
c+=(hash(px)-0.5)*u_grain+(hash(px*0.5+3.7)-0.5)*u_grain*0.4;
gl_FragColor=vec4(c,1.0);
}